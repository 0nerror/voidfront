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
  stick: { x: number; y: number; shown: boolean };
  course: { state: CourseState; elapsed: number; next: number; total: number; delta: number | null };
}

const mark = (): HudMark => ({ x: 0.5, y: 0.5, onScreen: true, angle: 0 });

export const createHudFrame = (): HudFrame => ({
  speed: 0, throttle: 0, boost: 1, boosting: false, gliding: false, shield: 1, hull: 1, alive: true, outOfBounds: false,
  nose: mark(), drift: mark(), gate: mark(), gateDistance: 0,
  stick: { x: 0, y: 0, shown: false },
  course: { state: 'waiting', elapsed: 0, next: 0, total: 0, delta: null },
});

/** Off-screen marks stop short of the clock and gauges. */
const EDGE_X = 0.86;
const EDGE_Y = 0.62;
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
