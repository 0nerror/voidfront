import { Quaternion, Vector3 } from 'three';
import { clamp } from '../core/math';
import { OPEN } from './Voices';

/** Metres per second, for the doppler effect. Real sound is slower, and would howl at these speeds. */
const SOUND = 900;
/** Metres over which the top end of a sound is lost. */
const HAZE = 1100;

export interface Placed {
  gain: number;
  pan: number;
  cutoff: number;
  distance: number;
}

/** Where the ear is, and what that does to a sound somewhere else. The player's own ship never passes through here. */
export class Spatial {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  private readonly inverse = new Quaternion();
  private readonly v = new Vector3();
  private readonly u = new Vector3();
  private readonly out: Placed = { gain: 0, pan: 0, cutoff: OPEN, distance: 0 };

  listen(position: Vector3, attitude: Quaternion, velocity: Vector3): void {
    this.position.copy(position);
    this.velocity.copy(velocity);
    this.inverse.copy(attitude).invert();
  }

  /** `reach` is the distance at which half the level is left. The result is reused by the next call. */
  place(where: Vector3, reach: number): Placed {
    const { v, out } = this;
    v.copy(where).sub(this.position);
    const distance = v.length();
    v.applyQuaternion(this.inverse);
    out.distance = distance;
    // Closer to how loudness falls off than one over distance, and it does reach nothing in the end
    out.gain = (reach / (reach + distance)) * clamp(1.35 - distance / (reach * 14), 0, 1);
    // Things on top of the ear come from everywhere; far things come from a point
    const side = distance < 0.01 ? 0 : v.x / distance;
    out.pan = clamp(side * clamp(distance / 30, 0, 1), -1, 1) * 0.85;
    const behind = distance > 1 && v.z > 0 ? 1 - 0.35 * (v.z / distance) : 1;
    out.cutoff = Math.max(700, OPEN * Math.exp(-distance / (HAZE + reach)) * behind);
    return out;
  }

  /** Playback rate of something moving past. */
  doppler(where: Vector3, velocity: Vector3): number {
    const { v, u } = this;
    v.copy(where).sub(this.position);
    const distance = v.length();
    if (distance < 1) return 1;
    const closing = -u.copy(velocity).sub(this.velocity).dot(v) / distance;
    return clamp(SOUND / (SOUND - clamp(closing, -500, 500)), 0.62, 1.7);
  }
}
