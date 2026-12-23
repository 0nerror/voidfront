import { ACTIONS, inputCode, type Action, type Bindings } from '@/data/schemas';
import type { Disposable } from '../core/Disposer';
import { clamp, damp } from '../core/math';
import type { PilotControls } from '../combat/Craft';
import { actionsFor, actionValue, readPad, shapeStick, type PadSnapshot } from './bindings';

export interface InputSettings {
  bindings: Bindings;
  sensitivity: number;
  invertPitch: boolean;
  recentre: boolean;
}

export interface InputEvents {
  /** A bound control went down. */
  onAction(action: Action): void;
  /** The browser took the mouse or keyboard away. */
  onInterrupted(): void;
}

const LEVER_RATE = 0.85;
const WHEEL_STEP = 0.08;
/** Mouse travel for full deflection at sensitivity 1, pixels. */
const MOUSE_THROW = 250;
/** Browsers sometimes report one huge jump while captured; no hand moves this far in one event. */
const MOUSE_SPIKE = 160;
const TOUCH_THROW = 74;
/** After this many refusals in a row, stop asking for the mouse at every key press. */
const MOST_REFUSALS = 4;

/**
 * Turns keyboard, mouse, gamepad and touch into PilotControls. The mouse is a virtual
 * stick: captured, movement pushes it; uncaptured (an embedded page may refuse capture),
 * the cursor's offset from the centre of the view is the stick, so flying always works.
 */
export class InputManager implements Disposable {
  /** Raw stick deflection inside the unit circle: +x right, +y up. For the HUD. */
  readonly stick = { x: 0, y: 0 };
  /** Throttle lever, 0..1. */
  lever = 0.5;
  private flying = false;
  private touch: { id: number; x: number; y: number } | null = null;
  private mouseSteers = false;
  /** Holding the mouse for a flight that is still loading. */
  private reserved = false;
  private refusals = 0;
  private strayed = false;
  private readonly held = new Set<string>();
  private readonly virtual = new Set<Action>();
  private pad: PadSnapshot | null = null;
  private padDown = new Set<string>();
  private listener: ((code: string | null) => void) | null = null;
  private readonly abort = new AbortController();

  constructor(
    private readonly surface: HTMLElement,
    private settings: InputSettings,
    private readonly events: InputEvents,
  ) {
    const on = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void, passive = true): void =>
      window.addEventListener(type, fn, { signal: this.abort.signal, passive });
    on('keydown', this.keyDown, false);
    on('keyup', (e) => this.held.delete(e.code));
    on('blur', () => this.interrupt());
    on('mousemove', this.mouseMove);
    on('mouseup', (e) => this.held.delete(`Mouse${e.button}`));
    on('mousedown', this.mouseDown);
    on('contextmenu', (e) => this.flying && e.preventDefault(), false);
    on('wheel', (e) => {
      if (this.flying) this.lever = clamp(this.lever - Math.sign(e.deltaY) * WHEEL_STEP, 0, 1);
    });
    on('pointermove', this.touchMove);
    on('pointerup', this.touchEnd);
    on('pointercancel', this.touchEnd);
    surface.addEventListener('pointerdown', this.touchStart, { signal: this.abort.signal });
    document.addEventListener(
      'mouseleave',
      () => {
        if (this.captured) return;
        const steering = this.flying && this.mouseSteers;
        this.centre();
        this.strayed = steering;
      },
      { signal: this.abort.signal },
    );
    document.addEventListener(
      'pointerlockchange',
      () => {
        this.centre();
        if (this.captured) this.refusals = 0;
        if (!this.captured && this.flying) this.interrupt();
      },
      { signal: this.abort.signal },
    );
  }

  configure(settings: InputSettings): void {
    this.settings = settings;
  }

  get captured(): boolean {
    return document.pointerLockElement === this.surface;
  }

  /** Whether the on-screen stick marker means anything right now. */
  get showsStick(): boolean {
    return this.mouseSteers || this.touch !== null;
  }

  /** The cursor was steering and has left the view, so the mouse does nothing until it comes back. */
  get adrift(): boolean {
    return this.strayed;
  }

  setFlying(flying: boolean): void {
    this.flying = flying;
    this.release();
    if (flying) {
      this.reserved = false;
      this.capture();
    } else if (this.captured && !this.reserved) document.exitPointerLock();
  }

  /**
   * Take the mouse now for a flight that starts once it has loaded. Browsers grant it only within
   * a few seconds of a click, and loading can take longer than that.
   */
  reserve(): void {
    this.reserved = true;
    this.capture();
  }

  /** The flight is not going to happen after all. */
  unreserve(): void {
    this.reserved = false;
    if (this.captured && !this.flying) document.exitPointerLock();
  }

  /** On-screen buttons press actions directly. */
  setVirtual(action: Action, down: boolean): void {
    if (!down) this.virtual.delete(action);
    else if (!this.virtual.has(action)) {
      this.virtual.add(action);
      if (this.flying) this.events.onAction(action);
    }
  }

  /** Resolve with the next control pressed on any device, or null if cancelled with Escape. */
  listen(done: ((code: string | null) => void) | null): void {
    this.listener = done;
  }

  /** Once per frame: read the gamepad and raise its presses. */
  poll(): void {
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    const found = pads.find((p) => p?.connected && p.buttons.length > 3);
    this.pad = found ? { buttons: found.buttons.map((b) => b.value), axes: found.axes } : null;
    const now = new Set<string>();
    if (this.pad) {
      this.pad.buttons.forEach((v, i) => v > 0.5 && now.add(`Pad:b${i}`));
      this.pad.axes.forEach((v, i) => Math.abs(v) > 0.6 && now.add(`Pad:a${i}${v > 0 ? '+' : '-'}`));
    }
    for (const code of now) if (!this.padDown.has(code)) this.press(code);
    this.padDown = now;
  }

  /** Fill in this step's controls and move the throttle lever. */
  sample(out: PilotControls, dt: number): PilotControls {
    const v = (a: Action) => (this.virtual.has(a) ? 1 : actionValue(this.settings.bindings, a, this.read));
    if (this.settings.recentre && !this.touch) {
      this.stick.x = damp(this.stick.x, 0, 2.2, dt);
      this.stick.y = damp(this.stick.y, 0, 2.2, dt);
    }
    const s = shapeStick(this.stick.x, this.stick.y);
    const invert = this.settings.invertPitch ? -1 : 1;
    const [climb, turn] = [v('pitchUp') - v('pitchDown'), v('yawRight') - v('yawLeft')];
    if (climb !== 0 || turn !== 0) this.strayed = false; // flying without the mouse, so it is not missed
    out.pitch = clamp(climb + s.y, -1, 1) * invert;
    out.yaw = clamp(turn + s.x, -1, 1);
    out.roll = clamp(v('rollRight') - v('rollLeft'), -1, 1);
    this.lever = clamp(this.lever + (v('throttleUp') - v('throttleDown')) * LEVER_RATE * dt, 0, 1);
    out.throttle = this.lever;
    out.boost = v('boost') > 0.5;
    out.glide = v('glide') > 0.5;
    out.firePrimary = v('firePrimary') > 0.4;
    out.fireSecondary = v('fireSecondary') > 0.4;
    out.decoy = v('decoy') > 0.5;
    return out;
  }

  dispose(): void {
    this.setFlying(false);
    this.abort.abort();
  }

  private readonly read = (code: string): number => {
    if (!code.startsWith('Pad:')) return this.held.has(code) ? 1 : 0;
    return this.pad ? readPad(this.pad, code.slice(4)) : 0;
  };

  private capture(): void {
    if (this.captured || matchMedia('(pointer: coarse)').matches) return;
    // Rejection is normal in embedded pages and just after Escape; cursor steering takes over until a click or key can ask again
    try {
      const request = this.surface.requestPointerLock() as Promise<void> | undefined;
      request?.catch(() => this.refusals++);
    } catch {
      return;
    }
  }

  private press(code: string): void {
    if (this.listener) {
      if (!inputCode.safeParse(code).success) return;
      const done = this.listener;
      this.listener = null;
      done(code === 'Escape' ? null : code);
      return;
    }
    for (const action of actionsFor(this.settings.bindings, code)) this.events.onAction(action);
    if (!this.flying) return;
    if (actionsFor(this.settings.bindings, code).includes('fullThrottle')) this.lever = 1;
    if (actionsFor(this.settings.bindings, code).includes('fullStop')) this.lever = 0;
  }

  private interrupt(): void {
    this.release();
    if (this.flying) this.events.onInterrupted();
  }

  private release(): void {
    this.held.clear();
    this.virtual.clear();
    this.touch = null;
    this.centre();
  }

  private centre(): void {
    this.stick.x = this.stick.y = 0;
    this.mouseSteers = this.strayed = false;
  }

  private readonly keyDown = (e: KeyboardEvent): void => {
    if (e.repeat) {
      if (this.flying) e.preventDefault();
      return;
    }
    if (this.listener) e.preventDefault();
    else if (e.metaKey || (e.ctrlKey && !e.code.startsWith('Control'))) return;
    if (this.flying && ACTIONS.some((a) => this.settings.bindings[a].includes(e.code))) e.preventDefault();
    this.held.add(e.code);
    this.press(e.code);
    if (this.flying && !this.captured && e.code !== 'Escape' && this.refusals < MOST_REFUSALS) this.capture();
  };

  private readonly mouseDown = (e: MouseEvent): void => {
    if (this.listener) {
      if (e.button > 0) this.press(`Mouse${e.button}`); // left click stays free to press menu buttons
      return;
    }
    if (!this.flying || e.target !== this.surface) return;
    this.capture();
    this.held.add(`Mouse${e.button}`);
    this.press(`Mouse${e.button}`);
  };

  private readonly mouseMove = (e: MouseEvent): void => {
    if (!this.flying || this.touch) return;
    const { stick } = this;
    if (this.captured) {
      const travel = (v: number) => (clamp(v, -MOUSE_SPIKE, MOUSE_SPIKE) * this.settings.sensitivity) / MOUSE_THROW;
      stick.x += travel(e.movementX);
      stick.y -= travel(e.movementY);
    } else {
      const { left, top, width, height } = this.surface.getBoundingClientRect();
      const reach = (Math.min(width, height) * 0.36) / this.settings.sensitivity;
      stick.x = (e.clientX - left - width / 2) / reach;
      stick.y = -(e.clientY - top - height / 2) / reach;
    }
    this.mouseSteers = true;
    this.strayed = false;
    this.limit();
  };

  private readonly touchStart = (e: PointerEvent): void => {
    // A primary touch means no other finger is down, so an older one still on record was lost
    if (e.pointerType === 'mouse' || !this.flying || (this.touch && !e.isPrimary)) return;
    this.touch = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };

  private readonly touchMove = (e: PointerEvent): void => {
    if (this.touch?.id !== e.pointerId) return;
    const reach = TOUCH_THROW / this.settings.sensitivity;
    this.stick.x = (e.clientX - this.touch.x) / reach;
    this.stick.y = -(e.clientY - this.touch.y) / reach;
    this.limit();
  };

  private readonly touchEnd = (e: PointerEvent): void => {
    if (this.touch?.id !== e.pointerId) return;
    this.touch = null;
    this.centre();
  };

  private limit(): void {
    const r = Math.hypot(this.stick.x, this.stick.y);
    if (r <= 1) return;
    this.stick.x /= r;
    this.stick.y /= r;
  }
}
