import { Quaternion, Vector3 } from 'three';
import type { FlightDef } from '@/data/schemas';
import { clamp, damp } from '../core/math';

/** What a pilot, human or AI, asks of a ship. Stick axes are -1..1. */
export interface FlightControls {
  /** + nose up */
  pitch: number;
  /** + nose right */
  yaw: number;
  /** + right wing down */
  roll: number;
  /** 0..1, a lever position rather than a rate */
  throttle: number;
  boost: boolean;
  /** Cut the engines and keep momentum while the nose swings free. */
  glide: boolean;
}

export const neutralControls = (): FlightControls => ({ pitch: 0, yaw: 0, roll: 0, throttle: 0, boost: false, glide: false });

const DEG = Math.PI / 180;
/** Rate error (rad/s) to angular acceleration demand. High enough that torque is the real limit. */
const RATE_GAIN = 10;
const SPEED_GAIN = 2.6;
const GRIP_GAIN = 2.6;
/** Share of sideways momentum that manoeuvring thrust redirects forward instead of cancelling. */
const REDIRECT = 0.55;
/** Boost tank level needed to light the afterburner, so an empty tank cannot stutter. */
const BOOST_MIN = 0.12;

/**
 * Arcade-leaning six-axis flight. Every response is a force or torque divided by mass or
 * inertia, so fitting heavier equipment later slows a ship down without special cases.
 *
 * The nose leads and velocity follows: turning leaves momentum sideways, and lateral thrust
 * works it off. That lag is where drift, overshoot and the reason to manage throttle live.
 */
export class FlightModel {
  readonly position = new Vector3();
  readonly quaternion = new Quaternion();
  readonly velocity = new Vector3();
  /** Body rates in rad/s: x pitch (+up), y yaw (+left), z roll (+left wing down). */
  readonly angularVelocity = new Vector3();
  /** Boost tank, 0..1. */
  boostCharge = 1;
  boosting = false;
  /** Smoothed 0..1 engine output, for plumes and camera. */
  thrust = 0;
  boostBlend = 0;
  private sinceBoost = Infinity;

  private readonly forward = new Vector3();
  private readonly lateral = new Vector3();
  private readonly spin = new Quaternion();
  private readonly axis = new Vector3();

  constructor(readonly def: FlightDef) {}

  reset(position: Vector3, quaternion: Quaternion, speed: number): void {
    this.position.copy(position);
    this.quaternion.copy(quaternion);
    this.velocity.set(0, 0, -speed).applyQuaternion(quaternion);
    this.angularVelocity.set(0, 0, 0);
    this.boostCharge = 1;
    this.boosting = false;
    this.boostBlend = 0;
    this.sinceBoost = Infinity;
  }

  get speed(): number {
    return this.velocity.length();
  }

  getForward(out: Vector3): Vector3 {
    return out.set(0, 0, -1).applyQuaternion(this.quaternion);
  }

  /** 0..1 multiplier on turn rate. Best at the corner speed; worse when crawling or flat out. */
  turnAuthority(): number {
    const { maxSpeed, cornerSpeed, boost } = this.def;
    const v = Math.min(this.speed / maxSpeed, 1);
    const off = v < cornerSpeed ? ((cornerSpeed - v) / cornerSpeed) * 0.22 : ((v - cornerSpeed) / (1 - cornerSpeed)) * 0.3;
    return (1 - off) * (1 - (1 - boost.turn) * this.boostBlend);
  }

  step(c: FlightControls, dt: number): void {
    this.updateBoost(c, dt);
    this.updateRotation(c, dt);
    this.updateVelocity(c, dt);
    this.position.addScaledVector(this.velocity, dt);
  }

  private updateBoost(c: FlightControls, dt: number): void {
    const { boost } = this.def;
    const wants = c.boost && !c.glide;
    this.boosting = wants && this.boostCharge > 0 && (this.boosting || this.boostCharge >= BOOST_MIN);
    if (this.boosting) {
      this.boostCharge = Math.max(0, this.boostCharge - dt / boost.seconds);
      this.sinceBoost = 0;
    } else {
      this.sinceBoost += dt;
      if (this.sinceBoost >= boost.rechargeDelay) this.boostCharge = Math.min(1, this.boostCharge + dt / boost.rechargeSeconds);
    }
    this.boostBlend = damp(this.boostBlend, this.boosting ? 1 : 0, this.boosting ? 7 : 3.5, dt);
    this.thrust = damp(this.thrust, c.glide ? 0 : this.boosting ? 1 : clamp(c.throttle, 0, 1), 6, dt);
  }

  private updateRotation(c: FlightControls, dt: number): void {
    const { turnRateDeg, torque, rotationalInertia } = this.def;
    const authority = this.turnAuthority() * (c.glide ? 1.2 : 1);
    const w = this.angularVelocity;
    const turn = (rate: number, demand: number, i: 0 | 1 | 2): number => {
      const target = clamp(demand, -1, 1) * turnRateDeg[i] * DEG * (i === 2 ? 1 : authority);
      const limit = torque[i] / rotationalInertia[i];
      return rate + clamp((target - rate) * RATE_GAIN, -limit, limit) * dt;
    };
    w.set(turn(w.x, c.pitch, 0), turn(w.y, -c.yaw, 1), turn(w.z, -c.roll, 2));
    const rate = w.length();
    if (rate > 1e-7) {
      this.spin.setFromAxisAngle(this.axis.copy(w).divideScalar(rate), rate * dt);
      this.quaternion.multiply(this.spin).normalize();
    }
  }

  private updateVelocity(c: FlightControls, dt: number): void {
    if (c.glide) return;
    const { mass, maxSpeed, mainThrust, retroThrust, lateralThrust, boost } = this.def;
    const v = this.velocity;
    const f = this.getForward(this.forward);
    const along = v.dot(f);
    this.lateral.copy(v).addScaledVector(f, -along);
    const slip = this.lateral.length();

    // Work off sideslip, turning part of it into forward speed. Never adds energy.
    const grip = lateralThrust / mass / (1 + this.boostBlend * 0.5);
    const shed = Math.min(slip, clamp(slip * GRIP_GAIN, 0, grip) * dt);
    const remaining = slip - shed;
    const ceiling = Math.sqrt(Math.max(0, along * along + slip * slip - remaining * remaining));
    let next = along >= 0 ? Math.min(along + shed * REDIRECT, ceiling) : along;

    const target = this.boosting ? maxSpeed * boost.speed : clamp(c.throttle, 0, 1) * maxSpeed;
    const push = (mainThrust / mass) * (this.boosting ? boost.thrust : 1);
    const brake = retroThrust / mass;
    const thrust = clamp((target - next) * SPEED_GAIN, -brake, push) * dt;
    // Engines stop adding speed at the limit whichever way the ship is sliding, so weaving
    // cannot beat the ship's top speed. Speed already carried above it is left to bleed off.
    const room = Math.sqrt(Math.max(0, Math.max(target ** 2, along * along + slip * slip) - remaining * remaining));
    next = thrust > 0 ? Math.max(next, Math.min(next + thrust, room)) : next + thrust;

    if (slip > 1e-6) this.lateral.multiplyScalar(remaining / slip);
    v.copy(this.lateral).addScaledVector(f, next);
  }
}
