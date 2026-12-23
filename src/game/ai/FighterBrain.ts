import { Quaternion, Vector3 } from 'three';
import type { DifficultyDef, DoctrineDef } from '@/data/schemas';
import type { Craft } from '../combat/Craft';
import { angleOff, leadPoint, sightPoint } from '../combat/targeting';
import { clamp } from '../core/math';
import type { Random } from '../core/random';
import type { CollisionWorld } from '../physics/CollisionWorld';
import { avoidObstacles, steerNose } from './steering';

export type Mood = 'form' | 'attack' | 'hold' | 'extend' | 'evade' | 'dodge' | 'withdraw';

const DEG = Math.PI / 180;
/** Inside this angle of someone's nose, a pilot counts as being shot at. */
const GUNSIGHT = 6 * DEG;
/** Passes closer than this, metres, are treated as a collision in the making. */
const MERGE_ROOM = 26;
/** Metres from the point under attack at which a run on a large ship ends. */
const BIG_BREAK = 260;
/** Seconds by which steerNose trails a steadily moving heading. */
const TRACKING_LAG = 0.28;

/**
 * One fighter pilot. Reads the same world the player sees and writes the same controls, so
 * it obeys the same inertia, energy and ammunition. Doctrine sets how it fights, difficulty
 * how well; Squadron tells it whether it is its turn to attack.
 */
export class FighterBrain {
  mood: Mood = 'form';
  /** Set by the squadron: this pilot may press the attack. */
  cleared = false;
  /** Ship to keep station on while forming up, and the slot to hold. */
  leader: Craft | null = null;
  readonly slot = new Vector3();
  /** Somewhere to be when there is nobody to fight, and how fast that place is moving. */
  post: { position: Vector3; speed: number } | null = null;
  private clock = 0;
  private until = 0;
  private burst = 0;
  private gunned = 0;
  private threatened = 0;
  private nextMissile: number;
  private nextWeave = 0;
  private judged = false;
  private quarry: Craft | null = null;
  private tracking = false;
  private readonly sweep = new Vector3();
  private readonly lastHeading = new Vector3();
  private readonly side: 1 | -1;
  private readonly weave = new Vector3();
  private readonly heading = new Vector3();
  private readonly to = new Vector3();
  private readonly lead = new Vector3();
  private readonly drift = new Vector3();
  private readonly attitude = new Quaternion();

  constructor(
    readonly craft: Craft,
    private readonly doctrine: DoctrineDef,
    private readonly skill: DifficultyDef,
    private readonly rng: Random,
  ) {
    this.side = rng.sign();
    this.nextMissile = skill.missileSeconds * rng.range(0.35, 1);
    craft.arms.wobble = skill.aimErrorDeg;
  }

  /** `bounds` is the sector radius; pilots turn back before leaving it. */
  think(dt: number, world: CollisionWorld, bounds: number): void {
    const { craft, skill } = this;
    const c = craft.controls;
    this.clock += dt;
    c.firePrimary = c.fireSecondary = c.decoy = c.boost = c.glide = false;
    c.throttle = 0.7;
    const target = craft.target;
    if (!target?.alive) {
      this.cruise(world);
      return;
    }
    const { position } = craft.flight;
    if (target !== this.quarry) this.engage(target);
    if (target.large && craft.targetPart && craft.targetPart.hull <= 0) this.pickPart(target);
    const breakRange = target.large ? BIG_BREAK : this.doctrine.breakRange;
    sightPoint(craft, target, this.to).sub(position);
    const distance = this.to.length();
    this.react(dt, target, distance);

    let boost = false;
    let level = false;
    switch (this.mood) {
      case 'form':
        level = true;
        boost = this.keepStation(distance);
        if (distance < this.doctrine.engageRange * 1.35 || craft.sinceHit < 1) this.enter(this.cleared ? 'attack' : 'hold');
        break;
      case 'attack':
        this.press(target, distance);
        boost = distance > this.doctrine.engageRange * 1.3 && angleOff(craft, this.lead) < 0.25;
        if (distance < breakRange || this.clock > this.until) this.enter('extend');
        else if (!this.cleared) this.enter('hold');
        break;
      case 'hold':
        this.circle(target, distance);
        if (this.cleared) this.enter('attack');
        break;
      case 'extend':
        this.weaveAway(0.55);
        boost = this.until - this.clock > 1;
        if (this.clock > this.until) this.enter(this.cleared ? 'attack' : 'hold');
        break;
      case 'evade':
        this.breakTurn(target);
        if (this.clock > this.until) this.enter(this.cleared ? 'attack' : 'hold');
        break;
      case 'dodge':
        boost = this.beamMissile();
        if (craft.threats.length === 0) this.enter('extend');
        break;
      case 'withdraw':
        this.weaveAway(0.8);
        boost = true;
        if (this.clock > this.until) this.enter('hold');
        break;
    }

    if (this.mood === 'attack') this.anticipate(dt);
    else this.tracking = false;
    const crowded = !target.large && this.keepClear(target);
    const out = position.length() / bounds;
    if (out > 0.85) this.heading.addScaledVector(position, -clamp((out - 0.85) * 12, 0, 2.5) / position.length()).normalize();
    const danger = avoidObstacles(craft.flight, world, this.heading);
    const off = steerNose(craft.flight, this.heading, c, 2.6 + skill.nerve * 2.4, level);
    if (danger > 0.55) {
      c.firePrimary = false;
      c.throttle = Math.min(c.throttle, 0.55);
      boost = false;
    } else if (off > 0.32 && !crowded) {
      // Slow to corner speed for the turn; better pilots judge it more finely
      c.throttle = Math.min(c.throttle, craft.flight.def.cornerSpeed + 0.3 * (1 - skill.nerve));
      boost = false;
    }
    c.boost = boost && off < 0.6 && (craft.flight.boosting || craft.flight.boostCharge > 0.3);
  }

  /** Notice threats, after a human delay, and decide once per threat whether to act. */
  private react(dt: number, target: Craft, distance: number): void {
    const { craft, skill, rng } = this;
    this.threatened = craft.threats.length > 0 ? this.threatened + dt : 0;
    if (this.threatened === 0) this.judged = false;
    if (this.threatened > skill.reaction + 0.25 && this.mood !== 'dodge') this.enter('dodge');
    if (this.mood === 'dodge' && !this.judged) {
      const nearest = Math.min(...craft.threats.map((m) => m.position.distanceTo(craft.flight.position)));
      if (nearest < 420) {
        this.judged = true;
        craft.controls.decoy = rng.next() < skill.decoy;
      }
    }
    if (this.mood === 'dodge' || this.mood === 'evade' || this.mood === 'withdraw') return;
    const { hull } = craft.def.durability;
    if (craft.hull < hull * this.doctrine.withdrawHull && craft.shield < 1 && craft.sinceHit < 0.5) {
      this.enter('withdraw');
      return;
    }
    const tracked = distance < 700 && angleOff(target, craft.flight.position) < GUNSIGHT;
    this.gunned = tracked || craft.sinceHit < 0.2 ? this.gunned + dt : Math.max(0, this.gunned - dt * 2);
    if (this.gunned > skill.reaction) {
      this.gunned = -1.2; // think about it again only after a while
      if (rng.next() < skill.evade) this.enter('evade');
    }
  }

  /** A new target: choose the weapon for it, and on a large ship, a place to hit. */
  private engage(target: Craft): void {
    this.quarry = target;
    this.craft.arms.choose(target);
    this.craft.targetPart = null;
    if (target.large) this.pickPart(target);
  }

  private pickPart(target: Craft): void {
    const systems = target.parts.filter((p) => p.hull > 0);
    const main = systems.filter((p) => p.kind !== 'turret');
    // Better pilots go for what matters
    const from = main.length > 0 && this.rng.next() < 0.35 + this.skill.nerve * 0.5 ? main : systems;
    this.craft.targetPart = from.length > 0 ? this.rng.pick(from) : null;
  }

  private enter(mood: Mood): void {
    const { doctrine, rng } = this;
    this.mood = mood;
    this.nextWeave = 0;
    const span =
      mood === 'attack' ? doctrine.attackSeconds * rng.range(0.8, 1.3)
      : mood === 'evade' ? rng.range(...doctrine.evadeSeconds)
      : mood === 'withdraw' ? 5
      : rng.range(...doctrine.extendSeconds);
    this.until = this.clock + span;
  }

  /**
   * A stick held on the lead point always trails a crossing target. Good pilots pull a little
   * further, by as much as the lead is moving; poor ones correct for only part of it.
   */
  private anticipate(dt: number): void {
    if (this.tracking) {
      this.drift.copy(this.heading).sub(this.lastHeading).divideScalar(dt);
      this.sweep.lerp(this.drift, 1 - Math.exp(-dt * 9));
    } else this.sweep.set(0, 0, 0);
    this.lastHeading.copy(this.heading);
    this.tracking = true;
    this.heading.addScaledVector(this.sweep, TRACKING_LAG * (0.45 + 0.55 * this.skill.nerve)).normalize();
  }

  /** Two ships closing head-on will hit unless someone gives way. Everyone gives way to their own right. */
  private keepClear(target: Craft): boolean {
    const { flight } = this.craft;
    this.drift.copy(target.flight.velocity).sub(flight.velocity); // relative motion
    const speed = this.drift.length();
    if (speed < 20) return false;
    const eta = -this.to.dot(this.drift) / (speed * speed);
    if (eta < 0 || eta > 1.3) return false;
    const miss = this.drift.multiplyScalar(eta).add(this.to); // where the target will be at closest approach
    if (miss.lengthSq() > MERGE_ROOM ** 2) return false;
    this.lead.set(1, 0.25, 0).applyQuaternion(flight.quaternion);
    this.heading.addScaledVector(miss.lengthSq() > 4 ? miss.normalize().negate() : this.lead, 1.4 - eta * 0.7).normalize();
    return true;
  }

  // ------------------------------------------------------------------ manoeuvres
  // Each sets `heading` (unit) and throttle.

  /** Nobody to fight: go to the post and keep pace with it, or fly straight on. */
  private cruise(world: CollisionWorld): void {
    const { craft, post } = this;
    const { flight, controls } = craft;
    this.mood = 'form';
    this.quarry = null;
    flight.getForward(this.heading);
    this.heading.y *= 0.96;
    if (post) {
      this.to.copy(this.slot).applyQuaternion(flight.quaternion).add(post.position).sub(flight.position);
      const distance = this.to.length();
      if (distance > 90) this.heading.lerp(this.to.divideScalar(distance), clamp(distance / 260, 0.25, 1));
      controls.throttle = clamp((post.speed + distance * 0.35) / flight.def.maxSpeed, 0.18, 1);
      controls.boost = distance > 1100 && flight.boostCharge > 0.3 && !flight.boosting ? true : flight.boosting && distance > 700;
    }
    const danger = avoidObstacles(flight, world, this.heading.normalize());
    if (danger > 0.4) controls.throttle = Math.min(controls.throttle, 0.5);
    const off = steerNose(flight, this.heading, controls);
    if (off > 0.4) controls.boost = false;
  }

  private keepStation(distance: number): boolean {
    const { leader, craft } = this;
    const c = craft.controls;
    if (!leader || leader === craft || !leader.alive) {
      this.heading.copy(this.to).normalize();
      c.throttle = 0.85;
      return distance > this.doctrine.engageRange * 2;
    }
    // Aim ahead of the slot; close along-track error with the throttle
    this.attitude.copy(leader.flight.quaternion);
    this.lead.copy(this.slot).applyQuaternion(this.attitude).add(leader.flight.position).sub(craft.flight.position);
    const ahead = leader.flight.getForward(this.heading);
    const along = this.lead.dot(ahead);
    c.throttle = clamp(leader.flight.speed / craft.flight.def.maxSpeed + along * 0.012, 0.2, 1);
    this.heading.multiplyScalar(140).add(this.lead).normalize();
    return along > 120;
  }

  private press(target: Craft, distance: number): void {
    const { craft, doctrine } = this;
    const { arms, flight, controls: c } = craft;
    const gun = arms.gun;
    leadPoint(craft, target, gun?.speed ?? 800, this.lead);
    this.heading.copy(this.lead).sub(flight.position).normalize();
    const off = angleOff(craft, this.lead);
    // Settle in behind instead of flashing past
    const pace = target.large ? 0.7 : target.flight.speed / flight.def.maxSpeed;
    c.throttle = clamp(pace + (distance - 220) / 300, 0.3, 0.6 + this.skill.nerve * 0.4);

    if (this.clock > this.burst + doctrine.burstSeconds + doctrine.burstPause) this.burst = this.clock;
    const inBurst = this.clock < this.burst + doctrine.burstSeconds;
    const cone = ((gun?.gimbalDeg ?? 2) + 0.8) * DEG;
    c.firePrimary = inBurst && !!gun && distance < Math.min(doctrine.engageRange, gun.range * 0.92) && off < cone;

    const mount = arms.missile;
    if (!mount || mount.ammo === 0 || this.clock < this.nextMissile) return;
    const ready = mount.weapon.guidance === 'seeking' ? arms.lock >= 1 && distance > 220 : distance < 520 && distance > 120 && off < 1.6 * DEG;
    if (ready) {
      c.fireSecondary = true;
      // Bombers exist to empty their racks
      this.nextMissile = this.clock + this.skill.missileSeconds * (target.large ? 0.35 : 1) * this.rng.range(0.8, 1.4);
    }
  }

  /** Waiting for a turn: orbit at stand-off range, nose never quite on the target. */
  private circle(target: Craft, distance: number): void {
    const outward = this.weave.copy(this.to).negate().divideScalar(Math.max(distance, 1));
    this.heading.set(0, this.side, 0.35).cross(outward).normalize();
    this.heading.addScaledVector(outward, clamp((this.doctrine.standoff + (target.large ? 500 : 0) - distance) / 260, -1.2, 1.2)).normalize();
    this.craft.controls.throttle = 0.62 + this.skill.nerve * 0.2;
  }

  /** Run from the target with changes of direction, so the run is not a free shot. */
  private weaveAway(amount: number): void {
    if (this.clock > this.nextWeave) {
      this.nextWeave = this.clock + this.rng.range(0.7, 1.3);
      this.weave.set(this.rng.range(-1, 1), this.rng.range(-0.7, 0.7), this.rng.range(-1, 1));
    }
    this.heading.copy(this.to).normalize().negate();
    this.craft.flight.getForward(this.lead);
    // Keep going roughly forward at first: turning back through the target helps nobody
    this.heading.lerp(this.lead, 0.5).addScaledVector(this.weave, amount).normalize();
    this.craft.controls.throttle = 1;
  }

  /** Hard turn across the attacker's nose, reversing now and then. */
  private breakTurn(attacker: Craft): void {
    const { flight, controls } = this.craft;
    if (this.clock > this.nextWeave) {
      this.nextWeave = this.clock + this.rng.range(0.7, 1.4);
      const line = attacker.flight.getForward(this.lead);
      this.weave.set(this.rng.range(-1, 1), this.rng.range(-1, 1), this.rng.range(-1, 1)).cross(line).normalize();
    }
    flight.getForward(this.heading).multiplyScalar(0.35).add(this.weave).normalize();
    controls.throttle = 0.6;
  }

  /** Put the missile on the beam, where its turn is hardest, and run once it is close. */
  private beamMissile(): boolean {
    const { flight, threats, controls } = this.craft;
    const threat = threats[0];
    if (!threat) return false;
    this.lead.copy(threat.position).sub(flight.position);
    const distance = this.lead.length();
    this.lead.divideScalar(Math.max(distance, 1));
    flight.getForward(this.heading);
    this.heading.addScaledVector(this.lead, -this.heading.dot(this.lead));
    if (this.heading.lengthSq() < 0.02) this.heading.set(this.side, 0.4, 0);
    this.heading.normalize();
    controls.throttle = distance < 260 ? 0.55 : 1;
    return distance > 260;
  }
}
