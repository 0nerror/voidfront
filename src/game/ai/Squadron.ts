import { Vector3 } from 'three';
import type { DifficultyDef, DoctrineDef } from '@/data/schemas';
import type { Craft } from '../combat/Craft';
import type { Random } from '../core/random';
import type { CollisionWorld } from '../physics/CollisionWorld';
import { FighterBrain } from './FighterBrain';

const TURN_SECONDS = 6;
/** How often targets are reconsidered. */
const RECONSIDER = 1.2;
/** Escorts answer anything this close to their charge. */
const ESCORT_RANGE = 1500;
/** Seconds a hit is held against whoever landed it. */
const GRUDGE = 7;
const HOLD_RANGE = 2200;
/** Pilots further than this from the player are simulated at a third of the rate. */
const DISTANT = 2600;

/** What a group is trying to do. References are live ships, resolved by whoever gives the order. */
export type Orders =
  | { kind: 'engage' }
  | { kind: 'assault'; targets: readonly Craft[] }
  | { kind: 'escort'; wards: readonly Craft[] }
  | { kind: 'hold'; at: Vector3 }
  | { kind: 'withdraw'; to: Vector3 };

/**
 * Pilots who fight as a unit: they arrive in formation, choose targets by their orders, and
 * take turns attacking so that being outnumbered is pressure, not an execution.
 */
export class Squadron {
  readonly brains: FighterBrain[];
  orders: Orders = { kind: 'engage' };
  private readonly turn = new Map<FighterBrain, number>();
  private readonly choice = new Map<FighterBrain, Craft | null>();
  private readonly post = { position: new Vector3(), speed: 0 };
  private clock = 0;
  private reconsider = 0;
  private beat = 0;

  constructor(
    crafts: readonly Craft[],
    private readonly doctrine: DoctrineDef,
    private readonly skill: DifficultyDef,
    rng: Random,
  ) {
    this.brains = crafts.map((craft, i) => {
      const brain = new FighterBrain(craft, doctrine, skill, rng);
      brain.slot.copy(new Vector3().fromArray(doctrine.formation[i % doctrine.formation.length]!));
      return brain;
    });
  }

  get active(): boolean {
    return this.brains.some((b) => b.craft.alive);
  }

  /** `viewer` is the player's position, for deciding who can be simulated coarsely. */
  think(dt: number, foes: readonly Craft[], world: CollisionWorld, bounds: number, viewer?: Vector3): void {
    this.clock += dt;
    this.beat++;
    const live = this.brains.filter((b) => b.craft.alive);
    const leader = live[0];
    if (!leader) return;
    this.reconsider -= dt;
    if (this.reconsider <= 0 || live.some((b) => {
      const chosen = this.choice.get(b);
      return chosen === undefined || chosen?.alive === false;
    })) {
      this.reconsider = RECONSIDER;
      this.chooseTargets(live, foes);
    }
    this.station(leader.craft);
    this.assign(live);
    live.forEach((brain, i) => {
      const { craft } = brain;
      brain.leader = leader.craft;
      brain.post = this.orders.kind === 'engage' || this.orders.kind === 'assault' ? null : this.post;
      craft.target = this.choice.get(brain) ?? null;
      const far = viewer !== undefined && craft.flight.position.distanceToSquared(viewer) > DISTANT ** 2;
      if (!far) brain.think(dt, world, bounds);
      else if ((this.beat + i) % 3 === 0) brain.think(dt * 3, world, bounds);
    });
  }

  /** One target for all, or one for each pair, as doctrine has it. */
  private chooseTargets(live: readonly FighterBrain[], foes: readonly Craft[]): void {
    const candidates = this.eligible(foes);
    const taken = new Set<Craft>();
    for (let i = 0; i < live.length; i++) {
      const brain = live[i]!;
      const shared = i === 0 ? undefined : this.doctrine.focus ? live[0]! : i % 2 === 1 ? live[i - 1]! : undefined;
      if (shared) {
        this.choice.set(brain, this.choice.get(shared) ?? null);
        continue;
      }
      const held = this.choice.get(brain);
      const target = this.provoked(brain.craft, foes) ?? this.nearest(brain.craft, candidates, taken, held ?? null);
      if (target) taken.add(target);
      this.choice.set(brain, target);
    }
  }

  /** A fighter sent after something else still turns on whoever is shooting it. A bomber does not. */
  private provoked(craft: Craft, foes: readonly Craft[]): Craft | null {
    const by = craft.lastHitBy;
    if (this.orders.kind !== 'assault' || craft.def.class === 'bomber' || !by?.alive || by.large || craft.sinceHit > GRUDGE || !foes.includes(by)) return null;
    return by.flight.position.distanceTo(craft.flight.position) < ESCORT_RANGE ? by : null;
  }

  private eligible(foes: readonly Craft[]): readonly Craft[] {
    const { orders } = this;
    const live = foes.filter((f) => f.alive);
    switch (orders.kind) {
      case 'engage':
        return live;
      case 'assault': {
        const wanted = live.filter((f) => orders.targets.includes(f));
        return wanted.length > 0 ? wanted : live;
      }
      case 'escort': {
        const wards = orders.wards.filter((w) => w.alive);
        if (wards.length === 0) return live;
        return live.filter((f) => wards.some((w) => f.flight.position.distanceTo(w.flight.position) < ESCORT_RANGE + w.reach || f.target === w));
      }
      case 'hold':
        return live.filter((f) => f.flight.position.distanceTo(orders.at) < HOLD_RANGE);
      case 'withdraw':
        return [];
    }
  }

  private nearest(craft: Craft, foes: readonly Craft[], taken: ReadonlySet<Craft>, held: Craft | null): Craft | null {
    const bomber = craft.def.class === 'bomber';
    let best: Craft | null = null;
    let score = Infinity;
    for (const foe of foes) {
      let s = foe.flight.position.distanceTo(craft.flight.position) + 200;
      if (foe.large !== bomber) s *= 2.6; // fighters hunt fighters, bombers hunt ships
      if (taken.has(foe)) s *= 1.5;
      if (foe === held) s *= 0.7;
      if (s < score) {
        score = s;
        best = foe;
      }
    }
    return best;
  }

  /** Where the group belongs while there is nothing to shoot. */
  private station(leader: Craft): void {
    const { orders, post } = this;
    if (orders.kind === 'escort') {
      const ward = orders.wards.find((w) => w.alive) ?? leader;
      post.position.set(0, 0, 0).copy(ward.flight.getForward(post.position)).multiplyScalar(ward.large ? ward.reach * 0.3 : 40);
      post.position.add(ward.flight.position);
      post.position.y += ward.large ? Math.min(260, ward.reach * 0.5 + 60) : 25;
      post.speed = ward.flight.speed;
    } else if (orders.kind === 'hold') {
      const a = this.clock * 0.16;
      post.position.set(Math.cos(a) * 320, 0, Math.sin(a) * 320).add(orders.at);
      post.speed = 60;
    } else if (orders.kind === 'withdraw') {
      post.position.copy(orders.to);
      post.speed = 400;
    }
  }

  /** Whoever has waited longest and is ready goes next, up to the difficulty's limit. */
  private assign(live: readonly FighterBrain[]): void {
    const busy = (b: FighterBrain) => b.mood === 'evade' || b.mood === 'dodge' || b.mood === 'withdraw';
    for (const b of live) {
      const since = this.turn.get(b);
      if (b.cleared && (busy(b) || (since !== undefined && this.clock - since > TURN_SECONDS && b.mood === 'extend'))) {
        b.cleared = false;
        this.turn.set(b, this.clock);
      }
    }
    // The limit is on attackers per victim
    const limit = this.skill.attackers;
    const pressed = new Map<Craft | null, number>();
    for (const b of live) if (b.cleared) pressed.set(b.craft.target, (pressed.get(b.craft.target) ?? 0) + 1);
    const waiting = live.filter((b) => !b.cleared && !busy(b)).sort((a, b) => (this.turn.get(a) ?? -1) - (this.turn.get(b) ?? -1));
    for (const b of waiting) {
      const victim = this.choice.get(b) ?? null;
      const n = pressed.get(victim) ?? 0;
      if (!victim || (n >= limit && !victim.large)) continue;
      pressed.set(victim, n + 1);
      b.cleared = true;
      this.turn.set(b, this.clock);
    }
  }
}
