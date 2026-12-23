import { Quaternion, Vector3 } from 'three';
import { clamp } from '../core/math';
import type { FlightControls, FlightModel } from '../physics/FlightModel';

/**
 * Flies toward a point using the same controls a person has. Proves courses are completable,
 * drives automated captures, and is the steering layer the Phase 3 AI will sit on.
 */
export class Autopilot {
  /** 0..1. How much of the ship's performance it dares to use. */
  constructor(private readonly nerve = 0.8) {}

  private readonly local = new Vector3();
  private readonly inverse = new Quaternion();

  steer(flight: FlightModel, target: Vector3, out: FlightControls): FlightControls {
    this.local.copy(target).sub(flight.position);
    const distance = this.local.length();
    // Aim off against current drift, so momentum carries the ship through the point
    const lead = Math.min(distance / Math.max(flight.speed, 30), 1.1);
    this.local.addScaledVector(flight.velocity, -lead * 0.55);
    this.inverse.copy(flight.quaternion).invert();
    this.local.applyQuaternion(this.inverse).normalize();
    const { x, y, z } = this.local;
    const up = Math.atan2(y, Math.hypot(x, z));
    const right = Math.atan2(x, -z);
    const off = Math.acos(clamp(-z, -1, 1));
    const w = flight.angularVelocity;
    out.pitch = clamp(up * 3.4 - w.x * 0.42, -1, 1);
    out.yaw = clamp(right * 3.4 + w.y * 0.42, -1, 1);
    // Bank so the stronger pitch axis helps on big corrections, level off otherwise
    const levelness = new Vector3(1, 0, 0).applyQuaternion(flight.quaternion).y;
    out.roll = off > 0.5 ? clamp(Math.atan2(x, Math.max(y, 0.05)) * 0.9, -1, 1) : clamp(levelness * 1.4, -0.6, 0.6);
    out.throttle = off > 1 ? 0.3 : off > 0.35 ? 0.42 + this.nerve * 0.15 : 0.55 + this.nerve * 0.45;
    out.boost = this.nerve > 0.7 && off < 0.09 && distance > 240 && (flight.boosting || flight.boostCharge > 0.35);
    out.glide = false;
    return out;
  }
}
