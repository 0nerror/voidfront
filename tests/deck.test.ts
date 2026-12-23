import { describe, expect, it } from 'vitest';
import { difficulties, missions, sectors, ships } from '@/data/registry';
import { newCareer } from '@/game/career/career';
import { missionSortie } from '@/game/career/sortie';
import type { SimEvent } from '@/game/combat/events';
import { SectorSim } from '@/game/sector/SectorSim';
import { modelOf, STEP } from './support';

/** The Commonwealth finale, with the player parked beside the Ark for a while. */
function beside(gap: number, seconds: number, prepare: (sim: SectorSim) => void): { sim: SectorSim; events: SimEvent[] } {
  const mission = missions.get('t6-the-long-watch');
  const { assignment } = missionSortie(newCareer('commonwealth', 'normal'), mission, null);
  const sim = new SectorSim(ships.get('tcn-halberd'), sectors.get(mission.sector), modelOf, difficulties.get('normal'), assignment);
  sim.step(sim.player.controls, STEP);
  const ark = sim.crafts.find((c) => c.def.id === 'tcn-ark')!;
  prepare(sim);
  const events: SimEvent[] = [];
  for (let t = 0; t < seconds; t += STEP) {
    sim.player.flight.position.copy(ark.flight.position);
    sim.player.flight.position.y += ark.reach + gap;
    sim.step(sim.player.controls, STEP);
    events.push(...sim.drain());
  }
  return { sim, events };
}
const spend = (sim: SectorSim) => {
  for (const m of sim.player.arms.missiles) m.ammo = 0;
};

describe('a carrier’s deck', () => {
  it('rearms a fighter that keeps close, once a minute', () => {
    const { sim, events } = beside(60, 20, spend);
    expect(events.filter((e) => e.type === 'deck')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'resupply')).toHaveLength(1);
    expect(sim.player.arms.missiles.every((m) => m.ammo === m.capacity)).toBe(true);
  });

  it('does not reach across the sector', () => {
    expect(beside(600, 8, spend).events.some((e) => e.type === 'resupply')).toBe(false);
  });

  it('is closed once the hangar is shot out', () => {
    const { events } = beside(60, 8, (sim) => {
      spend(sim);
      for (const p of sim.crafts.find((c) => c.def.id === 'tcn-ark')!.parts) if (p.kind === 'hangar') p.hull = 0;
    });
    expect(events.some((e) => e.type === 'resupply' || e.type === 'deck')).toBe(false);
  });

  it('is not called out for nothing', () => {
    expect(beside(60, 5, () => undefined).events.some((e) => e.type === 'resupply')).toBe(false);
  });
});
