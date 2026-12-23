import { Quaternion, Vector3 } from 'three';
import { weapons } from '@/data/registry';
import type { GunDef, ShipDef, SubsystemKind } from '@/data/schemas';
import { fitSpheres, hullSlices, hullTree, type HullSphere } from '../models/hullShape';
import type { Hardpoint, ShipModel } from '../models/ShipModel';
import { createContact, type CollisionBody, type CollisionWorld } from '../physics/CollisionWorld';
import { FlightModel, neutralControls, type FlightControls } from '../physics/FlightModel';
import { Arms } from './Arms';
import type { SimEvent } from './events';
import { Turret } from './Turret';

/** Neutral ships take no side, no shots and no damage. */
export type Team = 'friendly' | 'hostile' | 'neutral';

/** Everything a pilot can ask for. People and AI fill in the same structure. */
export interface PilotControls extends FlightControls {
  firePrimary: boolean;
  fireSecondary: boolean;
  decoy: boolean;
}

export const neutralPilot = (): PilotControls => ({ ...neutralControls(), firePrimary: false, fireSecondary: false, decoy: false });

/** A piece of a large ship that can be shot off it. */
export interface Part {
  kind: SubsystemKind | 'turret';
  name: string;
  /** Ship space. */
  at: Vector3;
  radius: number;
  hull: number;
  readonly max: number;
}

/** Below this closing speed a bump is paint damage only. */
const SAFE_IMPACT = 9;
const DAMAGE_PER_SPEED = 1.5;
const BOUNCE = 0.35;
const SCRAPE = 0.12;
/** Share of a hit that reaches a system through a raised shield. */
const BLEED = 0.3;
/** Longest that ion weapons can keep a ship down in one go. Large ships shrug most of it off. */
const MAX_DISRUPT = 5;

/** One ship in the simulation: motion, collision, shields, hull, systems and weapons. */
export class Craft {
  readonly flight: FlightModel;
  readonly arms: Arms;
  readonly controls = neutralPilot();
  readonly previous = { position: new Vector3(), quaternion: new Quaternion() };
  readonly spheres: readonly HullSphere[];
  /** Radius that encloses the ship. */
  readonly reach: number;
  /** The exact hull, for ships large enough to fly around. */
  readonly body: CollisionBody | null;
  readonly parts: Part[] = [];
  readonly turrets: Turret[] = [];
  /** What the HUD and radio call it. */
  name: string;
  /** Character at the controls. */
  pilot: string | null = null;
  hull: number;
  shield: number;
  /** In play: neither destroyed nor waiting to arrive. */
  alive = false;
  target: Craft | null = null;
  /** The part of the target being aimed at. */
  targetPart: Part | null = null;
  sinceHit = Infinity;
  /** Seconds until systems come back after an ion or EMP hit. */
  disrupted = 0;
  /** Share of enemy fire taken. Below 1 only for the player, at the lower difficulties. */
  harm = 1;
  /** 0..1, how much friendly jamming covers this ship now. */
  cover = 0;
  /** Who last hurt this ship, for kill credit. */
  lastHitBy: Craft | null = null;
  /** Everyone who has hurt it. */
  readonly hurtBy = new Set<Craft>();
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
    model: ShipModel,
  ) {
    const { collision } = def;
    this.name = def.name;
    this.flight = new FlightModel(def.flight);
    this.spheres =
      collision.kind === 'mesh' ? hullSlices(model)
      : collision.kind === 'auto' ? fitSpheres(model)
      : collision.spheres.map((s) => ({ at: new Vector3().fromArray(s.at), radius: s.radius }));
    this.body = collision.kind === 'mesh'
      ? { shape: hullTree(model), position: this.flight.position, quaternion: this.flight.quaternion, scale: 1, owner: this }
      : null;
    this.reach = this.body ? this.body.shape.radius : Math.max(...this.spheres.map((s) => s.at.length() + s.radius));
    this.arms = new Arms(def, model.hardpoints);
    this.hull = def.durability.hull;
    this.shield = def.durability.shield;
    this.fitOut(model.hardpoints);
  }

  /** Large enough to be flown around rather than into. */
  get large(): boolean {
    return this.body !== null;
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
    this.hurtBy.clear();
    this.target = this.targetPart = null;
    this.disrupted = 0;
    this.alive = true;
    for (const p of this.parts) p.hull = p.max;
    for (const t of this.turrets) t.reset();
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

  /** False once every part of this kind has been shot out. */
  has(kind: SubsystemKind): boolean {
    let found = false;
    for (const p of this.parts) {
      if (p.kind !== kind) continue;
      if (p.hull > 0) return true;
      found = true;
    }
    return !found;
  }

  /** World position of a part, or of the middle of the ship. */
  locate(part: { readonly at: Vector3 } | null, out: Vector3): Vector3 {
    if (!part) return out.copy(this.flight.position);
    return out.copy(part.at).applyQuaternion(this.flight.quaternion).add(this.flight.position);
  }

  step(dt: number, world: CollisionWorld, events: SimEvent[]): void {
    const { controls, def } = this;
    if (this.disrupted > 0) {
      this.disrupted -= dt;
      controls.throttle *= 0.3;
      controls.pitch *= 0.45;
      controls.yaw *= 0.45;
      controls.roll *= 0.45;
      controls.boost = controls.firePrimary = controls.fireSecondary = false;
    }
    if (this.body && !this.has('engines')) {
      controls.throttle = 0;
      controls.boost = false;
    }
    this.flight.step(controls, dt);
    if (!this.body) this.collide(dt, world, events);
    this.sinceHit += dt;
    const d = def.durability;
    if (!this.has('shields')) this.shield = Math.max(0, this.shield - d.shield * 0.2 * dt);
    else if (this.sinceHit > d.shieldDelay && this.disrupted <= 0) this.shield = Math.min(d.shield, this.shield + d.shieldRecharge * dt);
  }

  /**
   * Returns true if this destroyed the ship. Factors scale the damage to each layer. `at` is
   * where it landed, in ship space, so that large ships can lose the system under it.
   */
  damage(raw: number, events: SimEvent[], by: Craft | null = null, shieldFactor = 1, hullFactor = 1, at: Vector3 | null = null): boolean {
    const amount = by ? raw * this.harm : raw; // rocks make no allowances
    if (amount <= 0 || !this.alive || this.team === 'neutral') return false;
    this.sinceHit = 0;
    if (by) {
      this.lastHitBy = by;
      this.hurtBy.add(by);
    }
    const toShield = amount * shieldFactor;
    const spent = toShield <= 0 ? 0 : Math.min(1, this.shield / toShield);
    this.shield = Math.max(0, this.shield - toShield);
    const through = amount * (1 - spent) * hullFactor * (1 - this.def.deflect);
    if (at) this.wound(at, through + amount * spent * BLEED * hullFactor, events, by);
    this.hull -= through;
    if (this.hull > 0) return false;
    this.hull = 0;
    this.alive = false;
    this.target = this.targetPart = null;
    events.push({ type: 'destroyed', craft: this, by: by ?? this.lastHitBy, position: this.flight.position.clone(), velocity: this.flight.velocity.clone() });
    this.flight.velocity.set(0, 0, 0);
    this.flight.angularVelocity.set(0, 0, 0);
    return true;
  }

  disrupt(seconds: number, events: SimEvent[]): void {
    if (seconds <= 0 || this.team === 'neutral') return;
    const felt = this.body ? seconds * 0.12 : this.shield > 0 ? seconds * 0.35 : seconds;
    if (this.disrupted <= 0 && felt > 0.4) events.push({ type: 'disrupted', craft: this });
    this.disrupted = Math.min(MAX_DISRUPT, Math.max(0, this.disrupted) + felt);
  }

  /** Hurt the system nearest to a hit, if it is close enough to one. */
  private wound(at: Vector3, amount: number, events: SimEvent[], by: Craft | null): void {
    let nearest: Part | null = null;
    let best = Infinity;
    for (const p of this.parts) {
      if (p.hull <= 0) continue;
      const d = p.at.distanceTo(at) / p.radius;
      if (d < 1 && d < best) {
        best = d;
        nearest = p;
      }
    }
    if (!nearest || amount <= 0) return;
    nearest.hull = Math.max(0, nearest.hull - amount);
    if (nearest.hull > 0) return;
    if (nearest.kind === 'shields' && !this.has('shields')) this.shield = 0;
    events.push({ type: 'part', craft: this, part: nearest, by, position: this.locate(nearest, new Vector3()) });
  }

  private fitOut(hardpoints: readonly Hardpoint[]): void {
    const { capital } = this.def;
    if (!capital) return;
    for (const s of capital.subsystems) {
      this.parts.push({ kind: s.kind, name: s.name, at: new Vector3().fromArray(s.at), radius: s.radius, hull: s.hull, max: s.hull });
    }
    for (const mount of capital.turrets) {
      const gun = weapons.get(mount.weapon) as GunDef;
      const points = hardpoints.filter((h) => h.kind === 'turret' && h.id.startsWith(mount.prefix));
      if (points.length === 0) throw new Error(`Ship "${this.def.id}" has no turret hardpoints named "${mount.prefix}*"`);
      for (const point of points) {
        const part: Part = { kind: 'turret', name: gun.name, at: point.position, radius: 9 * (point.size ?? 1) + 3, hull: mount.hull, max: mount.hull };
        this.parts.push(part);
        this.turrets.push(new Turret(this, gun, point, part, mount.turnRateDeg, mount.prefers));
      }
    }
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
        const { normal, point, depth, body } = this.contact;
        flight.position.addScaledVector(normal, depth + 0.01);
        const drift = body?.owner ? body.owner.flight.velocity.dot(normal) : 0;
        this.strike(point, normal, drift - flight.velocity.dot(normal), events);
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
