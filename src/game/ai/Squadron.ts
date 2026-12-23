import { Vector3 } from 'three';
import type { DifficultyDef, DoctrineDef } from '@/data/schemas';
import type { Craft } from '../combat/Craft';
import { FighterBrain } from './FighterBrain';
import type { Random } from '../core/random';
import type { CollisionWorld } from '../physics/CollisionWorld';

const TURN_SECONDS = 6;

/**
 * Pilots who fight as a unit: they arrive in formation, share one target, and take turns
 * attacking it so that being outnumbered is pressure, not an execution.
 */
export class Squadron {
  readonly brains: FighterBrain[];
  private readonly turn = new Map<FighterBrain, number>();
  private clock = 0;

  constructor(
    crafts: readonly Craft[],
    doctrine: DoctrineDef,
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

  think(dt: number, foes: readonly Craft[], world: CollisionWorld, bounds: number): void {
    this.clock += dt;
    const live = this.brains.filter((b) => b.craft.alive);
    const leader = live[0];
    if (!leader) return;
    const target = nearest(leader.craft, foes);
    this.assign(live, target);
    for (const brain of live) {
      brain.leader = leader.craft;
      brain.craft.target = target;
      brain.think(dt, world, bounds);
    }
  }

  /** Whoever has waited longest and is ready goes next, up to the difficulty's limit. */
  private assign(live: readonly FighterBrain[], target: Craft | null): void {
    if (!target) return;
    const busy = (b: FighterBrain) => b.mood === 'evade' || b.mood === 'dodge' || b.mood === 'withdraw';
    for (const b of live) {
      const since = this.turn.get(b);
      if (b.cleared && (busy(b) || (since !== undefined && this.clock - since > TURN_SECONDS && b.mood === 'extend'))) {
        b.cleared = false;
        this.turn.set(b, this.clock);
      }
    }
    let free = this.skill.attackers - live.filter((b) => b.cleared).length;
    const waiting = live.filter((b) => !b.cleared && !busy(b)).sort((a, b) => (this.turn.get(a) ?? -1) - (this.turn.get(b) ?? -1));
    for (const b of waiting) {
      if (free-- <= 0) break;
      b.cleared = true;
      this.turn.set(b, this.clock);
    }
  }
}

function nearest(craft: Craft, foes: readonly Craft[]): Craft | null {
  let best: Craft | null = null;
  let distance = Infinity;
  for (const foe of foes) {
    if (!foe.alive) continue;
    const d = foe.flight.position.distanceToSquared(craft.flight.position);
    if (d < distance) {
      distance = d;
      best = foe;
    }
  }
  return best;
}
