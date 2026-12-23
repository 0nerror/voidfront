import { Vector3 } from 'three';
import { steerNose } from '../ai/steering';
import type { FlightControls, FlightModel } from '../physics/FlightModel';

/**
 * Flies toward a point using the same controls a person has. Proves courses are completable,
 * drives automated captures, and flies the title screen's race.
 */
export class Autopilot {
  /** 0..1. How much of the ship's performance it dares to use. */
  constructor(private readonly nerve = 0.8) {}

  private readonly local = new Vector3();

  steer(flight: FlightModel, target: Vector3, out: FlightControls): FlightControls {
    this.local.copy(target).sub(flight.position);
    const distance = this.local.length();
    // Aim off against current drift, so momentum carries the ship through the point
    const lead = Math.min(distance / Math.max(flight.speed, 30), 1.1);
    this.local.addScaledVector(flight.velocity, -lead * 0.55);
    const off = steerNose(flight, this.local, out);
    out.throttle = off > 1 ? 0.3 : off > 0.35 ? 0.42 + this.nerve * 0.15 : 0.55 + this.nerve * 0.45;
    out.boost = this.nerve > 0.7 && off < 0.09 && distance > 240 && (flight.boosting || flight.boostCharge > 0.35);
    out.glide = false;
    return out;
  }
}
