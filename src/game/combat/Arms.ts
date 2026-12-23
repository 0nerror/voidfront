import { Quaternion, Vector3 } from 'three';
import { weapons } from '@/data/registry';
import type { ArmamentDef, GunDef, MissileDef, ShipDef } from '@/data/schemas';
import { clamp } from '../core/math';
import type { Hardpoint } from '../models/ShipModel';
import type { CollisionWorld } from '../physics/CollisionWorld';
import type { Craft } from './Craft';
import type { SimEvent } from './events';
import type { Ordnance } from './Ordnance';
import { angleOff, leadPoint, sightPoint } from './targeting';

interface Mount<W> {
  weapon: W;
  points: Hardpoint[];
  next: number;
  cooldown: number;
}
export interface MissileMount extends Mount<MissileDef> {
  ammo: number;
  capacity: number;
}

const DEG = Math.PI / 180;
const NO_WEAPONS: ArmamentDef = { capacitor: 1, recharge: 1, decoys: 0, tuning: { lockRange: 1, lockSpeed: 1, gimbal: 1, spread: 1 }, primary: [], secondary: [] };
/** Guns with nothing to lead cross this far ahead. */
const CONVERGENCE = 600;
const DECOY_RELOAD = 0.8;
/** Once empty, the capacitor must recover this much before the guns fire again. */
const RESTART = 0.12;

/** A ship's weapons: capacitor, ammunition, missile lock and decoys. */
export class Arms {
  readonly def: ArmamentDef;
  readonly guns: Mount<GunDef>[];
  readonly missiles: MissileMount[];
  energy: number;
  decoys: number;
  selected = 0;
  /** 0..1. At 1 a seeking missile will follow the target. */
  lock = 0;
  /** Extra aiming error in degrees. AI pilots have some; a player's error is their own. */
  wobble = 0;
  private drained = false;
  private decoyCooldown = 0;
  private sight = 0;
  private blocked = false;
  private refusing = false;
  private readonly muzzle = new Vector3();
  private readonly aim = new Vector3();
  private readonly lead = new Vector3();
  private readonly tilt = new Quaternion();
  private readonly axis = new Vector3();

  constructor(ship: ShipDef, hardpoints: readonly Hardpoint[]) {
    this.def = ship.weapons ?? NO_WEAPONS;
    const find = (ids: readonly string[]) =>
      ids.map((id) => {
        const point = hardpoints.find((h) => h.id === id);
        if (!point) throw new Error(`Ship "${ship.id}" has no hardpoint "${id}"`);
        return point;
      });
    this.guns = this.def.primary.map((m) => ({ weapon: weapons.get(m.weapon) as GunDef, points: find(m.hardpoints), next: 0, cooldown: 0 }));
    this.missiles = this.def.secondary.map((m) => ({
      weapon: weapons.get(m.weapon) as MissileDef, points: find(m.hardpoints), next: 0, cooldown: 0, ammo: m.ammo, capacity: m.ammo,
    }));
    this.energy = this.def.capacitor;
    this.decoys = this.def.decoys;
  }

  get gun(): GunDef | null {
    return this.guns[0]?.weapon ?? null;
  }

  get missile(): MissileMount | null {
    return this.missiles[this.selected] ?? null;
  }

  rearm(): void {
    this.energy = this.def.capacitor;
    this.decoys = this.def.decoys;
    this.lock = 0;
    this.drained = false;
    for (const m of this.missiles) m.ammo = m.capacity;
  }

  /** Pick the rail best suited to a target. For pilots who do not press keys. */
  choose(target: Craft): void {
    const rank = (m: MissileMount) =>
      m.ammo === 0 ? 9 : m.weapon.targets === (target.large ? 'capital' : 'fighter') ? 0 : m.weapon.targets !== 'any' ? 8 : m.weapon.guidance === 'seeking' ? 1 : 2;
    let best = this.selected;
    this.missiles.forEach((m, i) => {
      if (rank(m) < rank(this.missiles[best]!)) best = i;
    });
    if (best !== this.selected) this.lock = 0;
    this.selected = best;
  }

  /** Whether the selected missile could ever lock this ship. */
  canLock(target: Craft): boolean {
    const kind = this.missile?.weapon.targets ?? 'any';
    return kind === 'any' || (kind === 'capital') === target.large;
  }

  cycle(): void {
    if (this.missiles.length > 1) this.selected = (this.selected + 1) % this.missiles.length;
    this.lock = 0;
  }

  step(dt: number, craft: Craft, world: CollisionWorld, ordnance: Ordnance, events: SimEvent[]): void {
    const { controls } = craft;
    this.energy = Math.min(this.def.capacitor, this.energy + this.def.recharge * dt);
    if (this.energy > this.def.capacitor * RESTART) this.drained = false;
    this.updateLock(dt, craft, world);
    for (const mount of this.guns) {
      mount.cooldown -= dt;
      if (!controls.firePrimary || this.drained) {
        mount.cooldown = Math.max(mount.cooldown, 0);
        continue;
      }
      while (mount.cooldown <= 0) {
        if (this.energy < mount.weapon.energy) {
          this.drained = true;
          events.push({ type: 'dry', craft });
          break;
        }
        this.energy -= mount.weapon.energy;
        mount.cooldown += 1 / mount.weapon.shotsPerSecond;
        this.shoot(mount, craft, world, ordnance, events);
      }
    }
    for (const m of this.missiles) m.cooldown = Math.max(0, m.cooldown - dt);
    if (!controls.fireSecondary) this.refusing = false;
    const mount = this.missile;
    if (controls.fireSecondary && mount && mount.cooldown === 0) this.launch(mount, craft, ordnance, events);
    this.decoyCooldown = Math.max(0, this.decoyCooldown - dt);
    if (controls.decoy && this.decoys > 0 && this.decoyCooldown === 0) {
      this.decoys--;
      this.decoyCooldown = DECOY_RELOAD;
      ordnance.dropDecoy(craft, events);
    }
  }

  private updateLock(dt: number, craft: Craft, world: CollisionWorld): void {
    const mount = this.missile;
    const { target } = craft;
    if (!mount || mount.weapon.guidance === 'none' || mount.ammo === 0 || !target?.alive || !this.canLock(target)) {
      this.lock = 0;
      return;
    }
    const { weapon } = mount;
    const { position } = craft.flight;
    sightPoint(craft, target, this.lead);
    this.aim.copy(this.lead).sub(position);
    const distance = this.aim.length();
    // Rock between the two ships breaks a lock, so cover is worth using
    this.sight -= dt;
    if (this.sight <= 0) {
      this.sight = 0.15;
      this.blocked = distance > 1 && world.raycast(position, this.aim.divideScalar(distance), distance) < distance;
    }
    const seen = !this.blocked && distance < weapon.lockRange * this.def.tuning.lockRange * Math.min(1, target.def.signature) && angleOff(craft, this.lead) < weapon.lockConeDeg * DEG;
    this.lock = clamp(this.lock + (seen ? (dt / weapon.lockSeconds) * this.def.tuning.lockSpeed * (1 - target.cover) : -dt * 1.8), 0, 1);
  }

  private shoot(mount: Mount<GunDef>, craft: Craft, world: CollisionWorld, ordnance: Ordnance, events: SimEvent[]): void {
    const { weapon } = mount;
    const { flight } = craft;
    this.fromPoint(mount, craft);
    const nose = flight.getForward(this.aim);
    if (craft.target?.alive) {
      leadPoint(craft, craft.target, weapon.speed, this.lead);
      if (angleOff(craft, this.lead) <= weapon.gimbalDeg * this.def.tuning.gimbal * DEG) nose.copy(this.lead).sub(this.muzzle).normalize();
      else this.converge(nose, flight.position);
    } else this.converge(nose, flight.position);
    const error = (weapon.spreadDeg * this.def.tuning.spread + this.wobble) * DEG;
    if (error > 0) {
      this.axis.set(ordnance.rng.range(-1, 1), ordnance.rng.range(-1, 1), ordnance.rng.range(-1, 1)).cross(nose).normalize();
      nose.applyQuaternion(this.tilt.setFromAxisAngle(this.axis, error * Math.sqrt(ordnance.rng.next())));
    }
    ordnance.fire(craft, weapon, this.muzzle, nose, world);
    events.push({ type: 'shot', craft, weapon, position: this.muzzle.clone() });
  }

  private converge(nose: Vector3, position: Vector3): void {
    nose.multiplyScalar(CONVERGENCE).add(position).sub(this.muzzle).normalize();
  }

  private launch(mount: MissileMount, craft: Craft, ordnance: Ordnance, events: SimEvent[]): void {
    // A seeker with no lock stays on the rail: holding the trigger fires it the moment it locks
    if (mount.ammo === 0 || (mount.weapon.guidance === 'seeking' && this.lock < 1)) {
      if (!this.refusing) events.push({ type: 'refused', craft });
      this.refusing = true;
      return;
    }
    mount.ammo--;
    mount.cooldown = mount.weapon.reloadSeconds;
    this.fromPoint(mount, craft);
    const locked = mount.weapon.guidance === 'seeking' ? craft.target : null;
    ordnance.launch(craft, mount.weapon, this.muzzle, craft.flight.getForward(this.aim), locked);
    events.push({ type: 'launch', craft, weapon: mount.weapon, position: this.muzzle.clone() });
  }

  private fromPoint(mount: Mount<unknown>, craft: Craft): void {
    const point = mount.points[mount.next]!;
    mount.next = (mount.next + 1) % mount.points.length;
    this.muzzle.copy(point.position).applyQuaternion(craft.flight.quaternion).add(craft.flight.position);
  }
}
