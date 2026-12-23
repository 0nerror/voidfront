import type { TriggerDef } from '@/data/story';

/** What a trigger can ask about the battle. */
export interface Facts {
  time: number;
  objective(id: string): 'hidden' | 'active' | 'done' | 'failed';
  gone(unit: string): boolean;
  arrived(unit: string): boolean;
  /** Lowest hull fraction in the unit. */
  health(unit: string): number;
  /** Metres from the player to the nearest ship of a unit, or to a point. */
  distance(to: { unit?: string | undefined; point?: readonly [number, number, number] | undefined }): number;
}

/** Remembers when a trigger's conditions first held, and fires once after its delay. */
export class Latch {
  private since: number | null = null;
  fired = false;

  constructor(private readonly def: TriggerDef | undefined) {}

  /** True exactly once. */
  test(facts: Facts): boolean {
    if (this.fired) return false;
    if (this.since === null) {
      if (!holds(this.def, facts)) return false;
      this.since = facts.time;
    }
    if (facts.time - this.since < (this.def?.delay ?? 0)) return false;
    this.fired = true;
    return true;
  }
}

function holds(t: TriggerDef | undefined, facts: Facts): boolean {
  if (!t) return true;
  if (t.at !== undefined && facts.time < t.at) return false;
  if (t.done !== undefined && facts.objective(t.done) !== 'done') return false;
  if (t.failed !== undefined && facts.objective(t.failed) !== 'failed') return false;
  if (t.gone !== undefined && !facts.gone(t.gone)) return false;
  if (t.arrived !== undefined && !facts.arrived(t.arrived)) return false;
  if (t.hurt !== undefined && facts.health(t.hurt.unit) >= t.hurt.below) return false;
  if (t.near !== undefined && facts.distance(t.near) > t.near.range) return false;
  return true;
}
