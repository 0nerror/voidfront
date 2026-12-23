import { Quaternion, Vector3 } from 'three';
import type { SectorDef, ShipDef } from '@/data/schemas';
import { CollisionWorld, createContact, type CollisionBody } from '../physics/CollisionWorld';
import { FlightModel, type FlightControls } from '../physics/FlightModel';
import { courseLine, layoutGates, NavCourse, type Medal, type NavGate } from './NavCourse';

export type SimEvent =
  | { type: 'impact'; point: Vector3; normal: Vector3; speed: number; shielded: boolean }
  | { type: 'destroyed'; position: Vector3; velocity: Vector3 }
  | { type: 'respawned' }
  | { type: 'recalled' }
  | { type: 'gate'; index: number; time: number }
  | { type: 'finish'; time: number; medal: Medal | null; record: boolean };

/** Below this closing speed a bump is paint damage only. */
const SAFE_IMPACT = 9;
const DAMAGE_PER_SPEED = 1.5;
const BOUNCE = 0.35;
const SCRAPE = 0.12;
const RESPAWN_SECONDS = 2.4;

/**
 * One pilot, one sector, no renderer. Everything here runs in a unit test, which is how the
 * course is proven flyable and the handling numbers stay honest.
 */
export class FlightSim {
  readonly flight: FlightModel;
  readonly world = new CollisionWorld();
  readonly gates: NavGate[];
  readonly course: NavCourse;
  readonly previous = { position: new Vector3(), quaternion: new Quaternion() };
  readonly spawn = { position: new Vector3(), quaternion: new Quaternion() };
  hull: number;
  shield: number;
  alive = true;
  time = 0;
  private sinceHit = Infinity;
  private respawnIn = 0;
  private events: SimEvent[] = [];
  private readonly spheres: Array<{ at: Vector3; radius: number }>;
  private readonly reach: number;
  private readonly candidates: CollisionBody[] = [];
  private readonly contact = createContact();
  private readonly move = new Vector3();
  private readonly centre = new Vector3();
  private readonly lever = new Vector3();
  private readonly inverse = new Quaternion();

  constructor(
    readonly ship: ShipDef,
    readonly sector: SectorDef,
  ) {
    if (ship.collision.kind !== 'spheres') throw new Error(`Ship "${ship.id}" cannot be flown: its collision shape is not spheres`);
    this.spheres = ship.collision.spheres.map((s) => ({ at: new Vector3().fromArray(s.at), radius: s.radius }));
    this.reach = Math.max(...this.spheres.map((s) => s.at.length() + s.radius));
    this.flight = new FlightModel(ship.flight);
    this.hull = ship.durability.hull;
    this.shield = ship.durability.shield;
    this.gates = layoutGates(sector);
    this.course = new NavCourse(this.gates, sector.course.medals, {
      onGate: (index, time) => this.events.push({ type: 'gate', index, time }),
      onFinish: (time, medal, record) => this.events.push({ type: 'finish', time, medal, record }),
    });
    this.spawn.position.fromArray(sector.spawn.position);
    this.spawn.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), (sector.spawn.yawDeg * Math.PI) / 180);
    this.restart();
  }

  /** The line the course follows; asteroid belts keep clear of it. */
  line(): ReturnType<typeof courseLine> {
    return courseLine(this.gates, this.spawn.position);
  }

  /** Back to the start with a fresh ship and a cleared clock. */
  restart(): void {
    this.course.reset();
    this.events = [];
    this.place(this.spawn.position, this.spawn.quaternion, 40);
  }

  get outOfBounds(): boolean {
    return this.flight.position.length() > this.sector.boundary;
  }

  /** Events since the last call, oldest first. */
  drain(): SimEvent[] {
    const list = this.events;
    this.events = [];
    return list;
  }

  step(controls: FlightControls, dt: number): void {
    this.time += dt;
    const { flight } = this;
    this.previous.position.copy(flight.position);
    this.previous.quaternion.copy(flight.quaternion);
    if (!this.alive) {
      if (this.course.state === 'running') this.course.elapsed += dt; // the clock does not wait
      this.respawnIn -= dt;
      if (this.respawnIn <= 0) this.respawn();
      return;
    }
    flight.step(controls, dt);
    this.collide(dt);
    this.regenerate(dt);
    this.course.update(this.previous.position, flight.position, dt);
    if (flight.position.length() > this.sector.boundary * 1.5) {
      this.restart();
      this.events.push({ type: 'recalled' });
    }
  }

  private regenerate(dt: number): void {
    const d = this.ship.durability;
    this.sinceHit += dt;
    if (this.sinceHit > d.shieldDelay) this.shield = Math.min(d.shield, this.shield + d.shieldRecharge * dt);
  }

  /** Re-walk this step's motion in short hops so nothing thin is skipped at boost speed. */
  private collide(dt: number): void {
    const { flight } = this;
    const travel = flight.velocity.length() * dt;
    if (this.world.near(flight.position, this.reach + travel, this.candidates).length === 0) return;
    this.move.copy(flight.position).sub(this.previous.position);
    const hops = Math.max(1, Math.ceil(this.move.length() / 0.9));
    for (let i = 1; i <= hops; i++) {
      flight.position.copy(this.previous.position).addScaledVector(this.move, i / hops);
      let touched = false;
      for (const s of this.spheres) {
        this.centre.copy(s.at).applyQuaternion(flight.quaternion).add(flight.position);
        if (!this.world.sphere(this.centre, s.radius, this.candidates, this.contact)) continue;
        touched = true;
        this.respond();
        if (!this.alive) return;
      }
      if (touched) return;
    }
  }

  private respond(): void {
    const { flight, contact } = this;
    const { normal, point, depth } = contact;
    flight.position.addScaledVector(normal, depth + 0.01);
    const closing = -flight.velocity.dot(normal);
    if (closing <= 0) return;
    flight.velocity.addScaledVector(normal, closing * (1 + BOUNCE)).multiplyScalar(1 - SCRAPE * Math.min(1, closing / 40));
    // An off-centre hit throws the nose round
    this.lever.copy(point).sub(flight.position);
    const kick = this.lever.cross(normal).applyQuaternion(this.inverse.copy(flight.quaternion).invert());
    flight.angularVelocity.addScaledVector(kick, Math.min(closing, 70) * 0.006);

    const shielded = this.shield > 0;
    if (closing > 2) this.events.push({ type: 'impact', point: point.clone(), normal: normal.clone(), speed: closing, shielded });
    this.damage(Math.max(0, closing - SAFE_IMPACT) * DAMAGE_PER_SPEED);
  }

  private damage(amount: number): void {
    if (amount <= 0 || !this.alive) return;
    this.sinceHit = 0;
    const absorbed = Math.min(this.shield, amount);
    this.shield -= absorbed;
    this.hull -= amount - absorbed;
    if (this.hull > 0) return;
    this.hull = 0;
    this.alive = false;
    this.respawnIn = RESPAWN_SECONDS;
    this.events.push({ type: 'destroyed', position: this.flight.position.clone(), velocity: this.flight.velocity.clone() });
    this.flight.velocity.set(0, 0, 0);
    this.flight.angularVelocity.set(0, 0, 0);
  }

  /** Mid-run, return to the last gate facing the next one; otherwise to the start. */
  private respawn(): void {
    const { course } = this;
    if (course.state === 'running' && course.next > 0) {
      const last = this.gates[course.next - 1]!;
      const target = this.gates[course.next]!.position;
      const ahead = target.clone().sub(last.position).normalize();
      this.place(last.position.clone().addScaledVector(ahead, 4), lookRotation(ahead), 60);
    } else {
      this.place(this.spawn.position, this.spawn.quaternion, 40);
    }
    this.events.push({ type: 'respawned' });
  }

  private place(position: Vector3, quaternion: Quaternion, speed: number): void {
    this.flight.reset(position, quaternion, speed);
    this.previous.position.copy(position);
    this.previous.quaternion.copy(quaternion);
    this.hull = this.ship.durability.hull;
    this.shield = this.ship.durability.shield;
    this.sinceHit = Infinity;
    this.alive = true;
  }
}

/** Rotation that points -Z along `direction` with the least roll. */
export function lookRotation(direction: Vector3): Quaternion {
  const yaw = Math.atan2(-direction.x, -direction.z);
  const pitch = Math.asin(Math.max(-1, Math.min(1, direction.y)));
  return new Quaternion()
    .setFromAxisAngle(new Vector3(0, 1, 0), yaw)
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch));
}
