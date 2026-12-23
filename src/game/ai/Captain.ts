import { Vector3 } from 'three';
import type { Craft } from '../combat/Craft';
import { neutralPilot } from '../combat/Craft';
import { clamp } from '../core/math';
import { steerNose } from './steering';

export type Course =
  | { kind: 'sail'; path: readonly Vector3[]; leave: boolean; throttle: number }
  /** Close with enemy ships and bring the broadside to bear. */
  | { kind: 'fight' }
  | { kind: 'drift' };

const FIGHTING_RANGE = 1300;
/** With nothing its size to fight, a warship patrols a circle this wide about where it stood. */
const PATROL = 700;

/** Steers a large ship or a transport. Its turrets look after themselves. */
export class Captain {
  course: Course = { kind: 'drift' };
  private leg = 0;
  private readonly heading = new Vector3();
  private readonly to = new Vector3();

  private readonly home = new Vector3();
  private placed = false;

  constructor(readonly craft: Craft) {}

  /** Reached the last waypoint with orders to leave. */
  finished = false;

  set orders(course: Course) {
    this.course = course;
    this.leg = 0;
    this.finished = false;
  }

  think(foes: readonly Craft[]): void {
    const { craft, course } = this;
    const { flight, controls } = craft;
    Object.assign(controls, neutralPilot());
    if (!this.placed) {
      this.placed = true;
      this.home.copy(flight.position);
    }
    if (course.kind === 'drift') return;
    if (course.kind === 'sail') {
      const goal = course.path[this.leg];
      if (!goal) return;
      this.to.copy(goal).sub(flight.position);
      const distance = this.to.length();
      const near = Math.max(90, craft.reach * 0.6);
      const last = this.leg === course.path.length - 1;
      if (distance < near) {
        if (!last) this.leg++;
        else if (course.leave) this.finished = true;
        else this.leg++;
      }
      this.steer(this.heading.copy(this.to).normalize(), last && !course.leave ? Math.min(course.throttle, distance / 600) : course.throttle);
      return;
    }
    let foe: Craft | null = null;
    let best = Infinity;
    for (const f of foes) {
      if (!f.alive || !f.large) continue;
      const d = f.flight.position.distanceTo(flight.position);
      if (d < best) {
        best = d;
        foe = f;
      }
    }
    if (!foe) {
      this.to.copy(this.home).sub(flight.position);
      const out = this.to.length();
      flight.getForward(this.heading).setY(0).normalize();
      if (out > PATROL) this.heading.addScaledVector(this.to, clamp((out - PATROL) / 400, 0, 2) / out).normalize();
      this.steer(this.heading, 0.3);
      return;
    }
    this.to.copy(foe.flight.position).sub(flight.position).normalize();
    // Across the line to the enemy when in range, toward them when not
    this.heading.set(-this.to.z, 0, this.to.x);
    if (this.heading.dot(flight.getForward(new Vector3())) < 0) this.heading.negate();
    const range = FIGHTING_RANGE + (foe.reach + craft.reach) * 0.3;
    this.heading.addScaledVector(this.to, clamp((best - range) / 500, -0.9, 3)).normalize();
    this.steer(this.heading, 0.6);
  }

  private steer(direction: Vector3, throttle: number): void {
    const { flight, controls } = this.craft;
    direction.y = clamp(direction.y, -0.35, 0.35); // large ships do not stand on their tails
    const off = steerNose(flight, direction.normalize(), controls, 2.2, true);
    if (this.craft.large) controls.roll = clamp(controls.roll, -0.5, 0.5);
    controls.throttle = off > 0.8 ? throttle * 0.5 : throttle;
  }
}
