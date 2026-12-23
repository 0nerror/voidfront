import { Quaternion, Vector3 } from 'three';

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Frame-rate independent exponential approach. `rate` is roughly "how many e-folds per second". */
export const damp = (current: number, target: number, rate: number, dt: number): number =>
  lerp(current, target, 1 - Math.exp(-rate * dt));

export const dampVec = (current: Vector3, target: Vector3, rate: number, dt: number): Vector3 =>
  current.lerp(target, 1 - Math.exp(-rate * dt));

export const dampQuat = (current: Quaternion, target: Quaternion, rate: number, dt: number): Quaternion =>
  current.slerp(target, 1 - Math.exp(-rate * dt));
