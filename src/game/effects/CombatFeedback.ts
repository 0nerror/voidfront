import { Color, Vector3 } from 'three';
import type { Craft } from '../combat/Craft';
import type { SimEvent } from '../combat/events';
import { clamp } from '../core/math';
import { FOUNDER_SECONDS } from '../entities/CraftVisual';
import { Random } from '../core/random';
import type { CameraRig } from '../rendering/camera/CameraRig';
import { PUFF_FIRE, PUFF_SMOKE, type EffectsSystem } from './EffectsSystem';

const SHIELD = new Color('#6fd8ff');
const SPARK = new Color('#ffb45a');
const BLAST = new Color('#ff9a3a');
const ARC = new Color('#9ff6ff');
const JUMP = new Color('#a9d8ff');
/** Ships trail smoke below this hull fraction, and fire below half of it. */
const WOUNDED = 0.5;

/** Turns simulation events into light, smoke and camera shake. Decides nothing. */
export class CombatFeedback {
  private readonly v = new Vector3();
  private readonly p = new Vector3();
  private readonly rng = new Random(1212);
  private readonly smoke = new Map<Craft, number>();
  private readonly colors = new Map<string, Color>();

  constructor(
    private readonly effects: EffectsSystem,
    private readonly rig: CameraRig,
    private readonly player: Craft,
  ) {}

  react(event: SimEvent): void {
    const { effects, rig, player } = this;
    switch (event.type) {
      case 'shot': {
        const { radius, color } = event.weapon.bolt;
        effects.burst(event.position, 2, radius * 8, radius * 12, 0.07, this.color(color), 0.7);
        if (event.craft === player) rig.addTrauma(0.012);
        break;
      }
      case 'launch':
        effects.burst(event.position, 2, 2, 3.5, 0.16, BLAST, 0.9);
        this.scatter(event.position, event.craft.flight.velocity, 5, 0.4, 1.2);
        if (event.craft === player) rig.addTrauma(0.12);
        break;
      case 'hit': {
        const tint = event.shielded ? SHIELD : SPARK;
        effects.burst(event.point, 0, 0.9, 3.2, 0.14, tint, 1);
        if (event.shielded) {
          this.v.copy(event.point).sub(event.craft.flight.position);
          effects.burst(event.point, 1, 1.5, 6.5, 0.3, SHIELD, 0.9, this.v);
        } else this.scatter(event.point, event.craft.flight.velocity, 3, 0.25, 0.8);
        if (event.craft === player) rig.addTrauma(event.shielded ? 0.14 : 0.26);
        break;
      }
      case 'ricochet':
        effects.burst(event.point, 0, 0.6, 2.6, 0.13, this.color(event.weapon.bolt.color), 0.9);
        this.v.copy(event.normal).multiplyScalar(7);
        effects.puff(PUFF_SMOKE, event.point, this.v, 0.5, 2, 0.7);
        break;
      case 'detonation':
        effects.explosion(event.position, 6.5, BLAST, this.v.copy(event.velocity).multiplyScalar(0.05));
        rig.addTrauma(this.near(event.position, 160) * 0.5);
        break;
      case 'decoy':
        effects.burst(event.position, 0, 1.5, 5, 0.18, BLAST, 1);
        break;
      case 'impact': {
        const force = clamp(event.speed / 90, 0, 1);
        if (event.craft === player) rig.addTrauma(0.2 + force * 0.6);
        effects.burst(event.point, 0, 1 + force * 2, 3 + force * 6, 0.18, SPARK, 1);
        if (event.shielded) effects.burst(event.craft.flight.position, 1, 5, 12, 0.35, SHIELD, 0.8, event.normal);
        this.scatter(event.point, this.v.copy(event.normal).multiplyScalar(6), 3 + force * 8, 0.3, 0.6 + force);
        break;
      }
      case 'destroyed': {
        if (event.craft.large) {
          this.founder(event.craft);
          break;
        }
        const size = event.craft.def.lengthMeters * 0.62;
        const drift = event.velocity.clone().multiplyScalar(0.22);
        effects.explosion(event.position, size, undefined, drift);
        // A second, off-centre blast as the reactor goes
        const second = event.position.clone().addScaledVector(drift, 0.28).add(this.v.randomDirection().multiplyScalar(size * 0.6));
        effects.later(0.28, () => effects.explosion(second, size * 0.7, BLAST, drift));
        rig.addTrauma(event.craft === player ? 1 : this.near(event.position, 320) * 0.7);
        break;
      }
      case 'part': {
        const size = event.part.kind === 'turret' ? event.part.radius * 0.5 : Math.min(26, event.part.radius * 0.35);
        effects.explosion(event.position, size, undefined, this.v.copy(event.craft.flight.velocity));
        rig.addTrauma(this.near(event.position, 500) * 0.5);
        break;
      }
      case 'disrupted':
        effects.burst(event.craft.flight.position, 1, 3, Math.min(60, event.craft.reach * 1.6), 0.6, ARC, 1);
        effects.burst(event.craft.flight.position, 0, 2, 9, 0.25, ARC, 1);
        if (event.craft === player) rig.addTrauma(0.5);
        break;
      case 'arrived':
      case 'departed': {
        const { reach } = event.craft;
        const line = event.craft.flight.getForward(new Vector3());
        effects.burst(event.position, 1, reach * 0.5, reach * 3, 0.5, JUMP, 1, line);
        effects.burst(event.position, 0, reach, reach * 3.4, 0.35, JUMP, 1);
        break;
      }
      default:
    }
  }

  /** A large ship breaks up from the inside: a string of blasts, then the reactor. */
  private founder(craft: Craft): void {
    const { effects, rig, rng } = this;
    const { position, quaternion } = craft.flight;
    const at = (p: Vector3) => p.applyQuaternion(quaternion).add(position);
    const { reach } = craft;
    const count = 12;
    for (let i = 0; i < count; i++) {
      const spot = at(new Vector3(rng.range(-0.12, 0.12), rng.range(-0.06, 0.12), rng.range(-0.75, 0.75)).multiplyScalar(reach));
      effects.later((i / count) * FOUNDER_SECONDS * 0.9, () => {
        effects.explosion(spot, reach * rng.range(0.05, 0.13));
        rig.addTrauma(this.near(spot, 900) * 0.4);
      });
    }
    const heart = position.clone();
    effects.later(FOUNDER_SECONDS * 0.94, () => {
      effects.explosion(heart, Math.min(150, reach * 0.42));
      effects.burst(heart, 1, reach * 0.3, reach * 2.6, 1.1, BLAST, 1, new Vector3(0.2, 1, 0.1));
      rig.addTrauma(0.3 + this.near(heart, 2500) * 0.7);
      for (const z of [-0.5, 0.5]) effects.explosion(at(new Vector3(0, 0, z * reach)), Math.min(90, reach * 0.24), BLAST);
    });
  }

  /** Smoke from damaged ships. Once per simulation step. */
  step(dt: number, crafts: readonly Craft[]): void {
    for (const c of crafts) {
      const health = c.hull / c.def.durability.hull;
      if (!c.alive || health > WOUNDED) continue;
      const wait = (this.smoke.get(c) ?? 0) - dt;
      if (wait > 0) {
        this.smoke.set(c, wait);
        continue;
      }
      this.smoke.set(c, 0.035 + health * 0.06);
      const { position, quaternion, velocity } = c.flight;
      if (c.large) {
        // Fires along the hull, rather than a trail
        this.p.set(this.rng.range(-0.1, 0.1), this.rng.range(0, 0.1), this.rng.range(-0.6, 0.6)).multiplyScalar(c.reach).applyQuaternion(quaternion).add(position);
        this.v.copy(velocity).multiplyScalar(0.6);
        const size = clamp(c.reach * 0.035, 3, 14);
        this.effects.puff(PUFF_SMOKE, this.p, this.v, size * 0.5, size * 1.8, 1.9, 0.6, 1, 0.8);
        this.effects.puff(PUFF_FIRE, this.p, this.v, size * 0.5, size * 0.9, 0.6, 1, 1.6, 0.6);
        this.smoke.set(c, 0.09);
        continue;
      }
      const tail = c.def.lengthMeters * 0.32;
      this.p.set(this.rng.range(-1, 1), this.rng.range(0, 0.7), tail).applyQuaternion(quaternion).add(position);
      this.v.copy(velocity).multiplyScalar(0.45);
      this.effects.puff(PUFF_SMOKE, this.p, this.v, 0.5, this.rng.range(1.6, 2.6), 1.1, 0, 1, 1.4);
      if (health < WOUNDED / 2) this.effects.puff(PUFF_FIRE, this.p, this.v, 0.4, 1, 0.45, 1, 2, 1);
    }
  }

  private near(position: Vector3, range: number): number {
    return clamp(1 - position.distanceTo(this.player.flight.position) / range, 0, 1);
  }

  private scatter(at: Vector3, drift: Vector3, count: number, r0: number, r1: number): void {
    const base = this.p.copy(drift);
    for (let i = 0; i < count; i++) {
      this.v.randomDirection().multiplyScalar(this.rng.range(4, 14)).add(base);
      this.effects.puff(PUFF_FIRE, at, this.v, r0, r1, this.rng.range(0.35, 0.8), 0.9, 2);
    }
  }

  private color(hex: string): Color {
    let c = this.colors.get(hex);
    if (!c) this.colors.set(hex, (c = new Color(hex)));
    return c;
  }
}
