import { doctrines, difficulties, sectors, ships } from '@/data/registry';
import type { ShipDef } from '@/data/schemas';
import { FighterBrain } from '@/game/ai/FighterBrain';
import type { EncounterResult, SimEvent } from '@/game/combat/events';
import { Random } from '@/game/core/random';
import { ModelLibrary } from '@/game/models/ModelLibrary';
import type { ShipModel } from '@/game/models/ShipModel';
import { SectorSim } from '@/game/sector/SectorSim';
import { buildSectorWorld } from '@/game/world/buildSectorWorld';

export const STEP = 1 / 60;

const library = new ModelLibrary();
const models = new Map<string, ShipModel>();
for (const def of ships.all()) models.set(def.id, await library.load(def));
export const modelOf = (def: ShipDef): ShipModel => models.get(def.id)!;

export interface FightLog {
  result: EncounterResult | null;
  events: SimEvent[];
  kills: number;
}

/** The dogfight with a computer pilot in the player's seat, using only the player's controls. */
export function arena(): { sim: SectorSim; fight(pilot: string, enemy: string, seed: number, limit?: number, each?: () => void): FightLog } {
  const sim = new SectorSim(ships.get('tcn-halberd'), sectors.get('ambush-belt'), modelOf, difficulties.get('normal'));
  const rocks = buildSectorWorld(sim, modelOf);
  return {
    sim,
    fight(pilot, enemy, seed, limit = 300, each) {
      sim.restart(difficulties.get(enemy));
      const brain = new FighterBrain(sim.player, doctrines.get('terran-wing'), difficulties.get(pilot), new Random(seed));
      brain.cleared = true;
      const events: SimEvent[] = [];
      let result: EncounterResult | null = null;
      for (let t = 0; t < limit && !result; t += STEP) {
        brain.think(STEP, sim.world, sim.sector.boundary);
        sim.step(sim.player.controls, STEP);
        rocks.update(STEP, sim.player.flight.position);
        each?.();
        for (const e of sim.drain()) {
          events.push(e);
          if (e.type === 'over') result = e.result;
        }
      }
      return { result, events, kills: sim.encounter!.kills };
    },
  };
}
