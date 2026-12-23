import { engineSounds, type EngineLayer, type EngineProfile } from '@/data/sound';
import type { Disposable } from '../core/Disposer';
import { clamp, damp } from '../core/math';
import type { CuePlayer } from './CuePlayer';
import { LoopVoice } from './LoopVoice';
import { OPEN } from './Voices';
import type { Mixer } from './Mixer';
import type { SampleBank } from './SampleBank';

/** What sort of engine it is. */
export interface EngineKind {
  faction: string;
  class: string;
  /** Fitted engine module, if it changes the sound. */
  drive?: string | undefined;
}

/** What the ship is doing. Plain numbers, so the sound room can drive an engine with sliders. */
export interface EngineState {
  /** Where the lever is, 0..1. */
  throttle: number;
  /** What the engine gives, 0..1. */
  thrust: number;
  /** Afterburner, 0..1. */
  boost: number;
  boosting: boolean;
  /** Speed as a share of the most it can do without boost. */
  speed: number;
  /** How hard it is turning, 0..1. */
  strain: number;
  /** 0..1 */
  hull: number;
  disrupted: boolean;
  /** Destroyed, docked or not yet launched: false. */
  running: boolean;
}

export const idling = (): EngineState => ({ throttle: 0, thrust: 0, boost: 0, boosting: false, speed: 0, strain: 0, hull: 1, disrupted: false, running: true });

export interface Voicing {
  pitch: [number, number];
  spool: number;
  unsteady: number;
  gain: Record<EngineLayer, number>;
  extra: Record<string, number>;
  loops: Record<EngineLayer, string>;
}

/** Faction first, then the kind of ship, then whatever has been bolted on. */
export function voicing({ faction, class: shipClass, drive }: EngineKind): Voicing {
  const base: EngineProfile = engineSounds.factions[faction] ?? engineSounds.factions.terran!;
  const v: Voicing = {
    pitch: [...base.pitch], spool: base.spool, unsteady: base.unsteady, gain: { ...base.gain }, extra: {},
    loops: { rumble: base.rumble, drive: base.drive, whine: base.whine, burn: base.burn },
  };
  for (const tweak of [engineSounds.classes[shipClass], drive ? engineSounds.drives[drive] : undefined]) {
    if (!tweak) continue;
    v.pitch = [v.pitch[0] * tweak.pitch, v.pitch[1] * tweak.pitch];
    v.spool *= tweak.spool;
    for (const layer of Object.keys(tweak.gain) as EngineLayer[]) v.gain[layer] *= tweak.gain[layer]!;
    for (const [id, g] of Object.entries(tweak.extra)) v.extra[id] = Math.max(v.extra[id] ?? 0, g);
  }
  return v;
}

export interface Levels {
  gain: Record<EngineLayer, number>;
  rate: Record<EngineLayer, number>;
  /** Hz. How open the exhaust sounds. */
  cutoff: number;
}

/**
 * The heart of it: what each layer does at these revolutions (0..1), afterburner and load.
 * The rumble never goes away, the middle rises with the revs, the whine climbs in pitch, and the
 * burn only arrives near full thrust and takes over under boost.
 */
export function levels(v: Voicing, revs: number, boost: number, load: number, inside: boolean): Levels {
  const [low, high] = v.pitch;
  const pitch = low + (high - low) * revs ** 0.85;
  const { gain } = v;
  return {
    gain: {
      rumble: gain.rumble * (0.62 + 0.38 * revs + 0.35 * boost) * (inside ? 1.15 : 1),
      drive: gain.drive * (0.42 + 0.58 * revs ** 1.2 + 0.12 * load) * (1 - 0.15 * boost) * (inside ? 1 : 0.95),
      whine: gain.whine * (0.16 + 0.84 * revs ** 1.6 + 0.25 * load + 0.2 * boost) * (inside ? 0.7 : 1),
      burn: gain.burn * (0.3 * clamp((revs - 0.45) / 0.55, 0, 1) ** 1.5 + 1.25 * boost) * (inside ? 0.85 : 1),
    },
    rate: {
      rumble: 1 + (pitch - 1) * 0.55 + 0.1 * boost,
      drive: pitch * (1 + 0.05 * load + 0.12 * boost),
      whine: pitch * (1 + 0.08 * load + 0.24 * boost),
      burn: 0.86 + 0.22 * revs + 0.12 * boost,
    },
    cutoff: (inside ? 3600 : 6500) + revs * (inside ? 3400 : 8500) + boost * 4000,
  };
}

const LAYERS: readonly EngineLayer[] = ['rumble', 'drive', 'whine', 'burn'];
/** Below this much hull an engine begins to suffer. */
const HURT = 0.45;
/** How fast an engine dies away once switched off, seconds. */
const SHUTDOWN = 0.25;

/**
 * The player's own engine. It is part of the ship the player is sitting in, so it has no position
 * and is never quieter for being far from the camera.
 */
export class EngineAudio implements Disposable {
  private loops: Partial<Record<EngineLayer, LoopVoice>> = {};
  private readonly extras = new Map<string, LoopVoice>();
  private voice: Voicing = voicing({ faction: 'terran', class: 'multirole-fighter' });
  private kind = '';
  private revs = 0;
  private load = 0;
  private power = 0;
  private wasBoosting = false;
  private lever = 0;
  private surge = 0;
  private sputter = 0;
  private sputterIn = 1;
  private sinceCreak = 0;
  private wobble = 0;
  private wander = 0;
  private clock = 0;

  constructor(private readonly mixer: Mixer, private readonly bank: SampleBank, private readonly cues: CuePlayer) {}

  /** Loops an engine needs, to fetch before the ship launches. */
  static loopsFor(kind: EngineKind): string[] {
    const v = voicing(kind);
    return [...Object.values(v.loops), ...Object.keys(v.extra), 'damage', 'rattle'];
  }

  fit(kind: EngineKind): void {
    const key = `${kind.faction}/${kind.class}/${kind.drive ?? ''}`;
    if (key === this.kind) return;
    this.kind = key;
    this.voice = voicing(kind);
    this.clear();
    for (const layer of LAYERS) this.loops[layer] = new LoopVoice(this.mixer, this.bank, this.voice.loops[layer], 'engines');
    for (const id of [...Object.keys(this.voice.extra), 'damage', 'rattle']) this.extras.set(id, new LoopVoice(this.mixer, this.bank, id, 'engines'));
  }

  /** Revolutions now, 0..1. */
  get turning(): number {
    return this.revs * this.power;
  }

  /** Every frame. `jolt` is how badly the airframe is being shaken from outside, 0..1. */
  update(dt: number, s: EngineState, inside: boolean, jolt = 0): void {
    const v = this.voice;
    this.clock += dt;
    this.power = damp(this.power, s.running ? 1 : 0, s.running ? 3.5 : 5, dt);
    const target = clamp(s.thrust * 0.94 + s.speed * 0.06, 0, 1);
    const rising = target > this.revs;
    const before = this.revs;
    this.revs = damp(this.revs, target, 1 / (v.spool * (rising ? 0.55 : 0.85)), dt);
    // Load is the engine working against something: spooling up, or hauling the nose round
    const effort = clamp((dt > 0 ? (this.revs - before) / dt : 0) * 0.9, 0, 1) + s.strain * 0.35;
    this.load = damp(this.load, clamp(effort, 0, 1), effort > this.load ? 9 : 3, dt);
    if (s.running) this.moments(dt, s);
    else this.wasBoosting = false;

    const hurt = clamp((HURT - s.hull) / HURT, 0, 1);
    const fault = this.fault(dt, hurt, s.disrupted, s.running);
    this.wobble = damp(this.wobble, Math.random() * 2 - 1, 4 + hurt * 16, dt);
    const uneven = 1 + this.wobble * (v.unsteady + hurt * 0.07);
    const { gain, rate, cutoff } = levels(v, this.revs, s.boost, this.load, inside);
    const sag = (1 - 0.42 * fault) * uneven * (0.35 + 0.65 * this.power);
    for (const layer of LAYERS) {
      // The rumble keeps going through a misfire, so the ship never seems to have switched off
      const drop = layer === 'rumble' ? 1 - 0.3 * fault : 1 - 0.85 * fault;
      this.loops[layer]?.set(gain[layer] * drop * this.power, rate[layer] * sag, cutoff * (1 - 0.6 * fault), 0, fault > 0.3 ? 0.02 : 0.06);
    }
    for (const [id, share] of Object.entries(v.extra)) {
      const alive = id === 'aether' ? 0.45 + 0.55 * this.revs + 0.3 * s.boost : 0.6 + 0.4 * this.revs;
      this.extras.get(id)?.set(share * alive * (1 - 0.5 * fault) * this.power, (0.84 + 0.3 * this.revs + 0.12 * s.boost) * sag, cutoff);
    }
    this.extras.get('damage')?.set((hurt * 0.75 + (s.disrupted ? 0.6 : 0)) * (0.5 + 0.5 * this.revs) * this.power, 0.85 + this.revs * 0.35 + this.wobble * 0.06, inside ? 5000 : 9000);
    const shake = clamp(s.boost * 0.5 + s.strain * 0.22 * s.speed + jolt, 0, 1);
    this.extras.get('rattle')?.set((inside ? 0.6 : 0.16) * shake * this.power, 0.9 + s.speed * 0.2, inside ? 9000 : 3000);
  }

  /** Switch off now. The fade runs on the sound card's clock, so slow frames or a loading screen cannot stretch it. */
  shut(): void {
    this.power = 0;
    for (const l of [...Object.values(this.loops), ...this.extras.values()]) l.set(0, 1, OPEN, 0, SHUTDOWN);
  }

  dispose(): void {
    this.clear();
  }

  private clear(): void {
    for (const l of Object.values(this.loops)) l.dispose();
    for (const l of this.extras.values()) l.dispose();
    this.loops = {};
    this.extras.clear();
  }

  /** The things a pilot does that an engine answers with more than a change of note. */
  private moments(dt: number, s: EngineState): void {
    if (s.boosting && !this.wasBoosting) this.cues.play('boost', { rate: clamp(1 / this.voice.spool ** 0.25, 0.75, 1.25) * 0.8 });
    if (!s.boosting && this.wasBoosting) this.cues.play('boost-end');
    this.wasBoosting = s.boosting;
    this.wander = damp(this.wander, s.throttle, 1.8, dt);
    if (s.throttle > this.lever + 0.001 && s.throttle - this.wander > 0.28 && this.surge <= 0 && !s.boosting) {
      this.cues.play('surge', { gain: 0.6 + (s.throttle - this.wander) * 0.7, rate: clamp(this.voice.pitch[1] / 1.25, 0.7, 1.2) });
      this.surge = 1.4;
    }
    this.lever = s.throttle;
    this.surge -= dt;
    this.sinceCreak += dt;
    if (s.strain * s.speed > 0.55 && this.sinceCreak > 2.2) {
      this.sinceCreak = Math.random();
      this.cues.play('creak', { gain: s.strain, rate: 0.85 + Math.random() * 0.3, pan: Math.random() - 0.5 });
    }
  }

  /** 0 when all is well, towards 1 while the engine misses. */
  private fault(dt: number, hurt: number, disrupted: boolean, running: boolean): number {
    if (disrupted && running) {
      this.sputter = 0.75 + 0.25 * Math.sin(this.clock * 31);
      return this.sputter;
    }
    this.sputter = Math.max(0, this.sputter - dt * 5);
    if (hurt <= 0.05 || !running) return this.sputter;
    this.sputterIn -= dt * (0.4 + hurt);
    if (this.sputterIn <= 0) {
      this.sputterIn = 0.35 + Math.random() * 2.6;
      this.sputter = 0.5 + 0.5 * hurt + Math.random() * 0.25;
      if (Math.random() < 0.25 + hurt * 0.5) this.cues.play('engine-cough', { gain: 0.5 + hurt * 0.5 });
    }
    return Math.min(1, this.sputter);
  }
}
