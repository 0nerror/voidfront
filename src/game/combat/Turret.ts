import { Quaternion, Vector3 } from 'three';
import type { GunDef } from '@/data/schemas';
import type { Hardpoint } from '../models/ShipModel';
import type { CollisionWorld } from '../physics/CollisionWorld';
import type { Craft, Part } from './Craft';
import type { SimEvent } from './events';
import type { Ordnance } from './Ordnance';
import { leadPoint } from './targeting';

const DEG = Math.PI / 180;
/** Turrets look for a better target this often, not every step. */
const LOOK_AROUND = 0.7;
/** Extra scatter, degrees, against a fighter at an ordinary top speed. */
const DODGE = 2.6;
const BURST = 1.1;
const REST = 1.5;
/** How far below its own deck a turret can point, as a sine. */
const HORIZON = -0.12;
/** Opens fire once pointing this close to the lead. */
const ON_TARGET = 3 * DEG;

/** One gun emplacement on a large ship. Picks its own targets, tracks them and fires in bursts. */
export class Turret {
  /** Where the barrels point, in ship space. */
  readonly aim: Vector3;
  private readonly up: Vector3;
  private target: Craft | null = null;
  private look = 0;
  private cooldown = 0;
  private cycle: number;
  private readonly lead = new Vector3();
  private readonly muzzle = new Vector3();
  private readonly axis = new Vector3();
  private readonly tilt = new Quaternion();
  private readonly inverse = new Quaternion();

  constructor(
    private readonly owner: Craft,
    readonly weapon: GunDef,
    readonly point: Hardpoint,
    readonly part: Part,
    private readonly turnRateDeg: number,
    private readonly prefers: 'fighter' | 'capital' | 'capital-only',
  ) {
    this.aim = point.direction.clone();
    this.up = point.up ?? new Vector3(0, 1, 0);
    this.cycle = (part.at.x * 0.13 + part.at.z * 0.07) % (BURST + REST); // neighbours fire out of step
  }

  get working(): boolean {
    return this.part.hull > 0;
  }

  reset(): void {
    this.aim.copy(this.point.direction);
    this.target = null;
    this.look = 0;
  }

  step(dt: number, foes: readonly Craft[], world: CollisionWorld, ordnance: Ordnance, wobble: number, events: SimEvent[]): void {
    const { owner, weapon, aim } = this;
    if (!this.working || owner.disrupted > 0) return;
    this.look -= dt;
    this.cycle = (this.cycle + dt) % (BURST + REST);
    this.cooldown = Math.max(0, this.cooldown - dt);
    owner.locate(this.part, this.muzzle);
    this.inverse.copy(owner.flight.quaternion).invert();
    if (this.look <= 0 || (this.target && !this.target.alive)) {
      this.look = LOOK_AROUND;
      this.target = this.choose(foes);
    }
    const { target } = this;
    if (!target) return;
    leadPoint(owner, target, weapon.speed, this.lead, this.muzzle);
    this.lead.sub(this.muzzle).applyQuaternion(this.inverse).normalize();
    const off = aim.angleTo(this.lead);
    if (off > 1e-4) {
      this.axis.crossVectors(aim, this.lead);
      if (this.axis.lengthSq() < 1e-8) this.axis.copy(this.up);
      aim.applyQuaternion(this.tilt.setFromAxisAngle(this.axis.normalize(), Math.min(off, this.turnRateDeg * DEG * dt)));
    }
    if (off > ON_TARGET || this.cycle > BURST || this.cooldown > 0) return;
    this.cooldown = (owner.has('weapons') ? 1 : 2) / weapon.shotsPerSecond;
    const direction = this.lead.copy(aim).applyQuaternion(owner.flight.quaternion);
    // Speed is armour: a gun this size cannot follow a fighter at full throttle
    const swing = target.large ? 0 : (target.flight.speed / 165) * DODGE;
    const error = (weapon.spreadDeg + wobble + swing + (owner.has('command') ? 0 : 1.6)) * DEG * Math.sqrt(ordnance.rng.next());
    this.axis.set(ordnance.rng.range(-1, 1), ordnance.rng.range(-1, 1), ordnance.rng.range(-1, 1)).cross(direction).normalize();
    direction.applyQuaternion(this.tilt.setFromAxisAngle(this.axis, error));
    this.muzzle.addScaledVector(direction, 7 * (this.point.size ?? 1));
    ordnance.fire(owner, weapon, this.muzzle, direction, world);
    events.push({ type: 'shot', craft: owner, weapon, position: this.muzzle.clone() });
  }

  /** Nearest enemy in range and above the deck, with a strong preference for its proper prey. */
  private choose(foes: readonly Craft[]): Craft | null {
    let best: Craft | null = null;
    let score = Infinity;
    for (const foe of foes) {
      if (!foe.alive || (this.prefers === 'capital-only' && !foe.large)) continue;
      this.lead.copy(foe.flight.position).sub(this.muzzle);
      const distance = Math.max(0, this.lead.length() - (foe.large ? foe.reach * 0.4 : 0));
      if (distance > this.weapon.range * 0.95) continue;
      if (this.lead.applyQuaternion(this.inverse).normalize().dot(this.up) < HORIZON) continue;
      const s = distance * (foe.large === (this.prefers !== 'fighter') ? 1 : 4);
      if (s < score) {
        score = s;
        best = foe;
      }
    }
    return best;
  }
}
