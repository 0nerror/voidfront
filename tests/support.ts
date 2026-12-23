import { campaigns, difficulties, doctrines, missions, sectors, ships } from '@/data/registry';
import type { ShipDef } from '@/data/schemas';
import { FighterBrain } from '@/game/ai/FighterBrain';
import { MissionPilot } from '@/game/ai/MissionPilot';
import { newCareer } from '@/game/career/career';
import { missionSortie, shipFor } from '@/game/career/sortie';
import type { MissionResult } from '@/game/mission/Mission';
import type { EncounterResult, SimEvent } from '@/game/combat/events';
import { Random } from '@/game/core/random';
import { buildModel } from '@/game/models/ModelLibrary';
import type { ShipModel } from '@/game/models/ShipModel';
import { SectorSim } from '@/game/sector/SectorSim';
import { buildSectorWorld } from '@/game/world/buildSectorWorld';

export const STEP = 1 / 60;

const models = new Map<string, ShipModel>();
export const modelOf = (def: ShipDef): ShipModel => {
  let model = models.get(def.id);
  if (!model) models.set(def.id, (model = buildModel(def)!));
  return model;
};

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

export interface Flown {
  result: MissionResult | null;
  events: SimEvent[];
  sim: SectorSim;
  seconds: number;
}

/** A mission from launch to debrief, with a computer pilot using only the player's controls. */
export function flyMission(id: string, pilot = 'hard', enemy = 'normal', seed = 1, limit = 600): Flown {
  const mission = missions.get(id);
  const campaign = campaigns.all().find((c) => c.missions.includes(id))!;
  const sortie = missionSortie(newCareer(campaign.id, enemy), mission, null);
  const { ship } = sortie;
  const flown = mission.classes.length > 0 && !mission.classes.includes(ship.class) ? shipFor(newCareer(campaign.id, enemy), mission, null) : ship;
  const sim = new SectorSim(flown, sectors.get(mission.sector), modelOf, difficulties.get(enemy), sortie.assignment);
  const rocks = buildSectorWorld(sim, modelOf);
  const brain = new MissionPilot(sim, difficulties.get(pilot), new Random(seed));
  const events: SimEvent[] = [];
  let result: MissionResult | null = null;
  let t = 0;
  for (; t < limit && !result; t += STEP) {
    brain.think(STEP);
    sim.step(sim.player.controls, STEP);
    rocks.update(STEP, sim.player.flight.position);
    for (const e of sim.drain()) {
      events.push(e);
      if (e.type === 'mission-over') result = e.result;
    }
  }
  return { result, events, sim, seconds: t };
}
