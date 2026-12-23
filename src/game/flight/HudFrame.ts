import { Vector3, type PerspectiveCamera } from 'three';
import type { CourseState } from './NavCourse';

/** A point on screen, in fractions of the view. Off-screen points sit on the edge with an angle. */
export interface HudMark {
  x: number;
  y: number;
  onScreen: boolean;
  /** Radians clockwise from up; where to turn when off-screen. */
  angle: number;
}

export type ContactKind = 'hostile' | 'target' | 'missile' | 'gate' | 'friend';

/** A blip on the scope: the centre is dead ahead, the rim directly behind. Each -1..1. */
export interface HudContact {
  x: number;
  y: number;
  kind: ContactKind;
}

export const MAX_CONTACTS = 28;
export const MAX_BRACKETS = 8;
export const MAX_FRIENDS = 8;
export const MAX_GOALS = 6;

/** Everything the HUD shows, rewritten in place every frame so the HUD never allocates. */
export interface HudFrame {
  speed: number;
  throttle: number;
  boost: number;
  boosting: boolean;
  gliding: boolean;
  shield: number;
  hull: number;
  alive: boolean;
  outOfBounds: boolean;
  nose: HudMark;
  drift: HudMark;
  gate: HudMark;
  gateDistance: number;
  /** The gate mark is a place to go rather than a gate. */
  waypoint: boolean;
  stick: { x: number; y: number; shown: boolean };
  course: { shown: boolean; state: CourseState; elapsed: number; next: number; total: number; delta: number | null };
  target: { shown: boolean; mark: HudMark; distance: number; shield: number; hull: number; name: string; /** 0..1 */ lock: number };
  /** Where to aim. `hot` once the guns can swing onto it. */
  lead: { shown: boolean; mark: HudMark; hot: boolean };
  /** Hostiles other than the target. Only the first `brackets` are live. */
  others: HudMark[];
  brackets: number;
  /** Allies and things of interest, with names. Only the first `allies` are live. */
  friends: Array<{ mark: HudMark; name: string }>;
  allies: number;
  /** The mission's list. Only the first `goals` are live. */
  objectives: Array<{ text: string; detail: string; state: 'active' | 'done' | 'failed'; optional: boolean }>;
  goals: number;
  mission: boolean;
  disrupted: boolean;
  /** The mouse was steering and has left the view. */
  adrift: boolean;
  /** Only the first `blips` are live. */
  contacts: HudContact[];
  blips: number;
  missiles: { incoming: number; nearest: number };
  arms: { energy: number; name: string; ammo: number; seeking: boolean; decoys: number };
  fight: { shown: boolean; wave: number; waves: number; left: number; time: number; kills: number; total: number };
  /** Count up on every hit landed, kill scored and hit taken, for the HUD to notice. */
  hits: number;
  kills: number;
  wounds: number;
}

const mark = (): HudMark => ({ x: 0.5, y: 0.5, onScreen: true, angle: 0 });

export const createHudFrame = (): HudFrame => ({
  speed: 0, throttle: 0, boost: 1, boosting: false, gliding: false, shield: 1, hull: 1, alive: true, outOfBounds: false,
  nose: mark(), drift: mark(), gate: mark(), gateDistance: 0, waypoint: false,
  stick: { x: 0, y: 0, shown: false },
  course: { shown: false, state: 'waiting', elapsed: 0, next: 0, total: 0, delta: null },
  target: { shown: false, mark: mark(), distance: 0, shield: 0, hull: 0, name: '', lock: 0 },
  lead: { shown: false, mark: mark(), hot: false },
  others: Array.from({ length: MAX_BRACKETS }, mark), brackets: 0,
  friends: Array.from({ length: MAX_FRIENDS }, () => ({ mark: mark(), name: '' })), allies: 0,
  objectives: Array.from({ length: MAX_GOALS }, () => ({ text: '', detail: '', state: 'active' as const, optional: false })), goals: 0,
  mission: false, disrupted: false, adrift: false,
  contacts: Array.from({ length: MAX_CONTACTS }, () => ({ x: 0, y: 0, kind: 'hostile' as ContactKind })), blips: 0,
  missiles: { incoming: 0, nearest: 0 },
  arms: { energy: 1, name: '', ammo: 0, seeking: false, decoys: 0 },
  fight: { shown: false, wave: 0, waves: 0, left: 0, time: 0, kills: 0, total: 0 },
  hits: 0, kills: 0, wounds: 0,
});

/** Off-screen marks stop short of the clock and gauges. */
const EDGE_X = 0.86;
const EDGE_Y = 0.48;
const view = new Vector3();

export function projectMark(world: Vector3, camera: PerspectiveCamera, out: HudMark): HudMark {
  view.copy(world).applyMatrix4(camera.matrixWorldInverse);
  const behind = view.z >= -0.01;
  const halfHeight = Math.tan((camera.fov * Math.PI) / 360) * Math.max(Math.abs(view.z), 0.01);
  const x = view.x / (halfHeight * camera.aspect);
  const y = view.y / halfHeight;
  out.angle = Math.atan2(view.x, view.y);
  out.onScreen = !behind && Math.abs(x) < 0.97 && Math.abs(y) < 0.95;
  if (out.onScreen) {
    out.x = 0.5 + x / 2;
    out.y = 0.5 - y / 2;
  } else {
    const dx = Math.sin(out.angle);
    const dy = Math.cos(out.angle);
    const k = 1 / Math.max(Math.abs(dx) / EDGE_X, Math.abs(dy) / EDGE_Y, 1e-6);
    out.x = 0.5 + (dx * k) / 2;
    out.y = 0.5 - (dy * k) / 2;
  }
  return out;
}
