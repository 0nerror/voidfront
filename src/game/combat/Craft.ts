import { Quaternion, Vector3 } from 'three';
import type { ShipDef } from '@/data/schemas';
import type { Hardpoint } from '../models/ShipModel';
import { createContact, type CollisionBody, type CollisionWorld } from '../physics/CollisionWorld';
import { FlightModel, neutralControls, type FlightControls } from '../physics/FlightModel';
import { Arms } from './Arms';
import type { SimEvent } from './events';

export type Team = 'friendly' | 'hostile';

/** Everything a pilot can ask for. People and AI fill in the same structure. */
export interface PilotControls extends FlightControls {
  firePrimary: boolean;
  fireSecondary: boolean;
  decoy: boolean;
}

export const neutralPilot = (): PilotControls => ({ ...neutralControls(), firePrimary: false, fireSecondary: false, decoy: false });

/** Below this closing speed a bump is paint damage only. */
const SAFE_IMPACT = 9;
const DAMAGE_PER_SPEED = 1.5;
const BOUNCE = 0.35;
const SCRAPE = 0.12;

/** One flyable ship in the simulation: motion, collision, shields, hull and weapons. */
export class Craft {
  readonly flight: FlightModel;
  readonly arms: Arms;
  readonly controls = neutralPilot();
  readonly previous = { position: new Vector3(), quaternion: new Quaternion() };
  readonly spheres: ReadonlyArray<{ at: Vector3; radius: number }>;
  /** Radius that encloses every collision sphere. */
  readonly reach: number;
  hull: number;
  shield: number;
  /** In play: neither destroyed nor waiting to arrive. */
  alive = false;
  target: Craft | null = null;
  sinceHit = Infinity;
  /** Who last hurt this ship, for kill credit. */
  lastHitBy: Craft | null = null;
  /** Missiles now homing on this ship. Rebuilt every step. */
  readonly threats: Array<{ position: Vector3; velocity: Vector3 }> = [];
  private readonly candidates: CollisionBody[] = [];
  private readonly contact = createContact();
  private readonly move = new Vector3();
  private readonly centre = new Vector3();
  private readonly lever = new Vector3();
  private readonly inverse = new Quaternion();

  constructor(
    readonly id: number,
    readonly def: ShipDef,
    readonly team: Team,
    hardpoints: readonly Hardpoint[],
  ) {
    if (def.collision.kind !== 'spheres') throw new Error(`Ship "${def.id}" cannot be flown: its collision shape is not spheres`);
    this.spheres = def.collision.spheres.map((s) => ({ at: new Vector3().fromArray(s.at), radius: s.radius }));
    this.reach = Math.max(...this.spheres.map((s) => s.at.length() + s.radius));
    this.flight = new FlightModel(def.flight);
    this.arms = new Arms(def, hardpoints);
    this.hull = def.durability.hull;
    this.shield = def.durability.shield;
  }

  /** Put a whole, rearmed ship here. */
  place(position: Vector3, quaternion: Quaternion, speed: number): void {
    this.flight.reset(position, quaternion, speed);
    this.previous.position.copy(position);
    this.previous.quaternion.copy(quaternion);
    this.hull = this.def.durability.hull;
    this.shield = this.def.durability.shield;
    this.sinceHit = Infinity;
    this.lastHitBy = null;
    this.target = null;
    this.alive = true;
    this.arms.rearm();
  }

  /** Full ammunition and shields, and part of the hull patched. */
  resupply(repair: number): void {
    const d = this.def.durability;
    this.hull = Math.min(d.hull, this.hull + d.hull * repair);
    this.shield = d.shield;
    this.arms.rearm();
  }

  remember(): void {
    this.previous.position.copy(this.flight.position);
    this.previous.quaternion.copy(this.flight.quaternion);
  }

  step(dt: number, world: CollisionWorld, events: SimEvent[]): void {
    this.flight.step(this.controls, dt);
    this.collide(dt, world, events);
    this.sinceHit += dt;
    const d = this.def.durability;
    if (this.sinceHit > d.shieldDelay) this.shield = Math.min(d.shield, this.shield + d.shieldRecharge * dt);
  }

  /** Returns true if this destroyed the ship. Factors scale the damage to each layer. */
  damage(amount: number, events: SimEvent[], by: Craft | null = null, shieldFactor = 1, hullFactor = 1): boolean {
    if (amount <= 0 || !this.alive) return false;
    this.sinceHit = 0;
    if (by) this.lastHitBy = by;
    const toShield = amount * shieldFactor;
    if (this.shield >= toShield && toShield > 0) {
      this.shield -= toShield;
      return false;
    }
    const spent = toShield > 0 ? this.shield / toShield : 0;
    this.shield = 0;
    this.hull -= amount * (1 - spent) * hullFactor;
    if (this.hull > 0) return false;
    this.hull = 0;
    this.alive = false;
    this.target = null;
    events.push({ type: 'destroyed', craft: this, by: by ?? this.lastHitBy, position: this.flight.position.clone(), velocity: this.flight.velocity.clone() });
    this.flight.velocity.set(0, 0, 0);
    this.flight.angularVelocity.set(0, 0, 0);
    return true;
  }

  /** Re-walk this step's motion in short hops so nothing thin is skipped at boost speed. */
  private collide(dt: number, world: CollisionWorld, events: SimEvent[]): void {
    const { flight } = this;
    const travel = flight.velocity.length() * dt;
    if (world.near(flight.position, this.reach + travel, this.candidates).length === 0) return;
    this.move.copy(flight.position).sub(this.previous.position);
    const hops = Math.max(1, Math.ceil(this.move.length() / 0.9));
    for (let i = 1; i <= hops; i++) {
      flight.position.copy(this.previous.position).addScaledVector(this.move, i / hops);
      let touched = false;
      for (const s of this.spheres) {
        this.centre.copy(s.at).applyQuaternion(flight.quaternion).add(flight.position);
        if (!world.sphere(this.centre, s.radius, this.candidates, this.contact)) continue;
        touched = true;
        flight.position.addScaledVector(this.contact.normal, this.contact.depth + 0.01);
        this.strike(this.contact.point, this.contact.normal, -flight.velocity.dot(this.contact.normal), events);
        if (!this.alive) return;
      }
      if (touched) return;
    }
  }

  /** Bounce off something at `closing` m/s along `normal`, and pay for it. */
  strike(point: Vector3, normal: Vector3, closing: number, events: SimEvent[]): void {
    if (closing <= 0) return;
    const { flight } = this;
    flight.velocity.addScaledVector(normal, closing * (1 + BOUNCE)).multiplyScalar(1 - SCRAPE * Math.min(1, closing / 40));
    // An off-centre hit throws the nose round
    this.lever.copy(point).sub(flight.position);
    const kick = this.lever.cross(normal).applyQuaternion(this.inverse.copy(flight.quaternion).invert());
    flight.angularVelocity.addScaledVector(kick, Math.min(closing, 70) * 0.006);
    if (closing > 2) {
      events.push({ type: 'impact', craft: this, point: point.clone(), normal: normal.clone(), speed: closing, shielded: this.shield > 0 });
    }
    this.damage(Math.max(0, closing - SAFE_IMPACT) * DAMAGE_PER_SPEED, events);
  }
}
