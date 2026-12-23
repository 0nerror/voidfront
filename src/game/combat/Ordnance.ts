import { Quaternion, Ray, Vector3 } from 'three';
import type { GunDef, MissileDef } from '@/data/schemas';
import { clamp } from '../core/math';
import { Random } from '../core/random';
import { createContact, type CollisionBody, type CollisionWorld } from '../physics/CollisionWorld';
import type { Craft, Part } from './Craft';
import type { SimEvent } from './events';

export interface Bolt {
  weapon: GunDef;
  owner: Craft;
  position: Vector3;
  velocity: Vector3;
  direction: Vector3;
  age: number;
  life: number;
  /** Age at which it meets rock or hull, found once when fired. */
  stopAt: number;
  normal: Vector3;
}

export interface Decoy {
  position: Vector3;
  velocity: Vector3;
  age: number;
}

export interface Missile {
  weapon: MissileDef;
  owner: Craft;
  target: Craft | Decoy | null;
  /** Aimed at one part of a large ship. */
  part: Part | null;
  position: Vector3;
  velocity: Vector3;
  speed: number;
  age: number;
}

const MAX_BOLTS = 640;
const DECOY_LIFE = 3.2;
/** Chance that a decoy pulls a missile off its target. */
const DECOY_PULL = 0.72;
const DECOY_REACH = 1000;
/** Seekers lose a target that gets this far off their nose. */
const SEEKER_CONE = 1.15;
/** Missiles fly straight and unarmed for this long, clear of the launching ship. */
const ARMING = 0.3;
/** Generous edges on fighters: near misses that look like hits, are. */
const HIT_MARGIN = 0.55;

const opposed = (a: Craft, b: Craft): boolean => a.team !== b.team && a.team !== 'neutral';
const isCraft = (t: Craft | Decoy): t is Craft => 'flight' in t;

/** Everything in flight between ships: bolts, missiles and decoys. */
export class Ordnance {
  readonly rng = new Random(90210);
  readonly bolts: Bolt[] = [];
  readonly missiles: Missile[] = [];
  readonly decoys: Decoy[] = [];
  private readonly spare: Bolt[] = [];
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  private readonly seg = new Vector3();
  private readonly centre = new Vector3();
  private readonly goal = new Vector3();
  private readonly axis = new Vector3();
  private readonly turn = new Quaternion();
  private readonly near: CollisionBody[] = [];
  private readonly contact = createContact();
  private readonly ray = new Ray();
  private readonly rayHit = { normal: new Vector3(), distance: 0 };
  private readonly closest = { point: new Vector3(), distance: 0 };
  private readonly inverse = new Quaternion();
  private readonly spot = new Vector3();

  clear(): void {
    this.spare.push(...this.bolts.splice(0));
    this.missiles.length = 0;
    this.decoys.length = 0;
  }

  fire(owner: Craft, weapon: GunDef, position: Vector3, direction: Vector3, world: CollisionWorld): void {
    if (this.bolts.length >= MAX_BOLTS) return;
    const b: Bolt = this.spare.pop() ?? {
      weapon, owner, position: new Vector3(), velocity: new Vector3(), direction: new Vector3(), normal: new Vector3(), age: 0, life: 0, stopAt: 0,
    };
    b.weapon = weapon;
    b.owner = owner;
    b.position.copy(position);
    b.velocity.copy(direction).multiplyScalar(weapon.speed).add(owner.flight.velocity);
    const speed = b.velocity.length();
    b.direction.copy(b.velocity).divideScalar(speed);
    b.age = 0;
    b.life = weapon.range / weapon.speed;
    b.stopAt = world.raycast(position, b.direction, speed * b.life, b.normal) / speed;
    this.bolts.push(b);
  }

  launch(owner: Craft, weapon: MissileDef, position: Vector3, direction: Vector3, target: Craft | null): void {
    const carried = Math.max(0, owner.flight.velocity.dot(direction));
    const speed = Math.max(carried + 40, 90);
    this.missiles.push({ weapon, owner, target, part: target ? owner.targetPart : null, position: position.clone(), velocity: direction.clone().multiplyScalar(speed), speed, age: 0 });
  }

  dropDecoy(craft: Craft, events: SimEvent[]): void {
    const { flight } = craft;
    const back = flight.getForward(new Vector3()).multiplyScalar(-28);
    const decoy: Decoy = {
      position: flight.position.clone().addScaledVector(back, 0.25),
      velocity: flight.velocity.clone().multiplyScalar(0.35).add(back).add(new Vector3(0, -14, 0).applyQuaternion(flight.quaternion)),
      age: 0,
    };
    this.decoys.push(decoy);
    events.push({ type: 'decoy', craft, position: decoy.position.clone() });
    for (const m of this.missiles) {
      if (m.target === craft && m.position.distanceTo(flight.position) < DECOY_REACH && this.rng.next() < DECOY_PULL) m.target = decoy;
    }
  }

  step(dt: number, crafts: readonly Craft[], world: CollisionWorld, events: SimEvent[]): void {
    this.stepBolts(dt, crafts, events);
    for (let i = this.decoys.length - 1; i >= 0; i--) {
      const d = this.decoys[i]!;
      d.age += dt;
      d.velocity.multiplyScalar(Math.exp(-0.8 * dt));
      d.position.addScaledVector(d.velocity, dt);
      if (d.age > DECOY_LIFE) this.decoys.splice(i, 1);
    }
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      if (!this.stepMissile(this.missiles[i]!, dt, crafts, world, events)) this.missiles.splice(i, 1);
    }
    for (const c of crafts) c.threats.length = 0;
    for (const m of this.missiles) if (m.target && isCraft(m.target)) m.target.threats.push(m);
  }

  private stepBolts(dt: number, crafts: readonly Craft[], events: SimEvent[]): void {
    const { bolts } = this;
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i]!;
      if (this.advance(b, dt, crafts, events)) continue;
      bolts[i] = bolts[bolts.length - 1]!;
      bolts.pop();
      this.spare.push(b);
    }
  }

  private advance(b: Bolt, dt: number, crafts: readonly Craft[], events: SimEvent[]): boolean {
    const left = Math.min(dt, b.stopAt - b.age, b.life - b.age);
    this.from.copy(b.position);
    b.position.addScaledVector(b.velocity, left);
    for (const craft of crafts) {
      if (!craft.alive || !opposed(craft, b.owner)) continue;
      const t = craft.body ? this.pierce(this.from, b.position, craft) : this.sweep(this.from, b.position, craft, b.weapon.bolt.radius + HIT_MARGIN);
      if (t < 0) continue;
      const point = this.from.clone().lerp(b.position, t);
      events.push({ type: 'hit', craft, by: b.owner, point, shielded: craft.shield > 0, weapon: b.weapon });
      craft.disrupt(b.weapon.disrupt, events);
      craft.damage(b.weapon.damage, events, b.owner, b.weapon.shieldFactor, b.weapon.hullFactor, craft.body ? this.spot : null);
      return false;
    }
    b.age += dt;
    if (b.age >= b.stopAt) {
      events.push({ type: 'ricochet', point: b.position.clone(), normal: b.normal.clone(), weapon: b.weapon });
      return false;
    }
    return b.age < b.life;
  }

  /** Where a short segment meets a large ship's exact hull, 0..1, or -1. Leaves the spot, in ship space, in `spot`. */
  private pierce(from: Vector3, to: Vector3, craft: Craft): number {
    const { position, quaternion } = craft.flight;
    this.seg.copy(to).sub(from);
    const length = this.seg.length();
    if (length < 1e-6 || from.distanceTo(position) > craft.reach + length) return -1;
    this.inverse.copy(quaternion).invert();
    this.ray.origin.copy(from).sub(position).applyQuaternion(this.inverse);
    this.ray.direction.copy(this.seg).divideScalar(length).applyQuaternion(this.inverse);
    if (!craft.body!.shape.raycast(this.ray, length, this.rayHit)) return -1;
    this.spot.copy(this.ray.origin).addScaledVector(this.ray.direction, this.rayHit.distance);
    return this.rayHit.distance / length;
  }

  /** Earliest contact, 0..1 along a step, between a moving point and a moving ship; -1 for none. */
  private sweep(from: Vector3, to: Vector3, craft: Craft, margin: number): number {
    // Work in the ship's moving frame so fast crossing targets cannot slip between steps
    const a = this.to.copy(from).sub(craft.previous.position);
    const seg = this.seg.copy(to).sub(craft.flight.position).sub(a);
    const length = seg.lengthSq();
    const closest = (centre: Vector3): number => (length < 1e-9 ? 0 : clamp((centre.dot(seg) - a.dot(seg)) / length, 0, 1));
    const missBy = (centre: Vector3, t: number): number =>
      (a.x + seg.x * t - centre.x) ** 2 + (a.y + seg.y * t - centre.y) ** 2 + (a.z + seg.z * t - centre.z) ** 2;
    this.centre.set(0, 0, 0);
    if (missBy(this.centre, closest(this.centre)) > (craft.reach + margin) ** 2) return -1;
    let first = 2;
    for (const s of craft.spheres) {
      this.centre.copy(s.at).applyQuaternion(craft.flight.quaternion);
      const t = closest(this.centre);
      if (t < first && missBy(this.centre, t) < (s.radius + margin) ** 2) first = t;
    }
    return first > 1 ? -1 : first;
  }

  private stepMissile(m: Missile, dt: number, crafts: readonly Craft[], world: CollisionWorld, events: SimEvent[]): boolean {
    m.age += dt;
    m.speed = Math.min(m.weapon.speed + m.owner.flight.def.maxSpeed * 0.3, m.speed + m.weapon.acceleration * dt);
    if (m.target && (isCraft(m.target) ? !m.target.alive : m.target.age >= DECOY_LIFE)) m.target = null;
    if (m.target && m.age > ARMING) this.guide(m, m.target, dt);
    m.velocity.setLength(m.speed);
    this.from.copy(m.position);
    m.position.addScaledVector(m.velocity, dt);

    if (m.age > ARMING) {
      for (const craft of crafts) {
        if (!craft.alive || craft.body || !opposed(craft, m.owner)) continue;
        const t = this.sweep(this.from, m.position, craft, m.weapon.fuse);
        if (t < 0) continue;
        m.position.lerpVectors(this.from, m.position, t);
        return this.detonate(m, crafts, events);
      }
      if (m.target && !isCraft(m.target) && m.position.distanceTo(m.target.position) < m.weapon.fuse) return this.detonate(m, crafts, events);
    }
    world.near(m.position, 1 + m.speed * dt, this.near);
    // Friendly hulls are not in the way: a missile leaving a hangar should not end there
    for (let i = this.near.length - 1; i >= 0; i--) if (this.near[i]!.owner && !opposed(this.near[i]!.owner as Craft, m.owner)) this.near.splice(i, 1);
    if (this.near.length > 0) {
      const hops = Math.ceil((m.speed * dt) / 1.4);
      for (let i = 1; i <= hops; i++) {
        this.to.copy(this.from).addScaledVector(m.velocity, (dt * i) / hops);
        if (!world.sphere(this.to, 0.7, this.near, this.contact)) continue;
        m.position.copy(this.to);
        return this.detonate(m, crafts, events);
      }
    }
    return m.age < m.weapon.life || this.detonate(m, crafts, events);
  }

  private guide(m: Missile, target: Craft | Decoy, dt: number): void {
    const velocity = isCraft(target) ? target.flight.velocity : target.velocity;
    if (isCraft(target)) target.locate(m.part && m.part.hull > 0 ? m.part : null, this.goal);
    else this.goal.copy(target.position);
    this.goal.sub(m.position);
    const eta = Math.min(this.goal.length() / m.speed, 1.6);
    if (m.velocity.angleTo(this.goal) > SEEKER_CONE) {
      m.target = null; // overshot or out-turned: it will not come back round
      return;
    }
    this.goal.addScaledVector(velocity, eta);
    const angle = m.velocity.angleTo(this.goal);
    if (angle < 1e-4) return;
    this.axis.crossVectors(m.velocity, this.goal).normalize();
    m.velocity.applyQuaternion(this.turn.setFromAxisAngle(this.axis, Math.min(angle, (m.weapon.turnRateDeg * Math.PI * dt) / 180)));
  }

  /** Always returns false: the missile is spent. */
  private detonate(m: Missile, crafts: readonly Craft[], events: SimEvent[]): false {
    const { weapon } = m;
    events.push({ type: 'detonation', position: m.position.clone(), weapon, velocity: m.velocity.clone() });
    for (const craft of crafts) {
      if (!craft.alive || !opposed(craft, m.owner)) continue;
      const gap = craft.body ? this.standoff(m.position, craft, weapon.blastRadius) : Math.max(0, craft.flight.position.distanceTo(m.position) - 3);
      if (gap > weapon.blastRadius) continue;
      const force = 1 - (gap / weapon.blastRadius) * 0.6;
      craft.disrupt(weapon.disrupt * force, events);
      craft.damage(weapon.damage * force, events, m.owner, weapon.shieldFactor, weapon.hullFactor, craft.body ? this.spot : null);
    }
    return false;
  }

  /** Metres from a point to a large hull, or Infinity beyond `range`. Leaves the nearest spot in `spot`. */
  private standoff(from: Vector3, craft: Craft, range: number): number {
    const { position, quaternion } = craft.flight;
    if (from.distanceTo(position) > craft.reach + range) return Infinity;
    this.spot.copy(from).sub(position).applyQuaternion(this.inverse.copy(quaternion).invert());
    if (!craft.body!.shape.closest(this.spot, range, this.closest)) return Infinity;
    this.spot.copy(this.closest.point);
    return this.closest.distance;
  }
}
