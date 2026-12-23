import { sectors, ships } from '@/data/registry';
import type { ShipDef } from '@/data/schemas';
import type { MissionDef } from '@/data/story';
import type { Sortie } from '../flight/FlightGame';
import { absent, activeShip, type Career, type OwnedShip } from './career';
import { fit, stockLoadout } from './fitting';

/** A fight or a course with no story round it, in a ship straight from the yard. */
export const instantAction = (sector: string, difficulty: string, ship = 'tcn-halberd'): Sortie => ({
  sector: sectors.get(sector).id, ship: fit(ships.get(ship), stockLoadout(ships.get(ship))).ship, difficulty, assignment: null,
});

export const allowed = (mission: MissionDef, ship: ShipDef): boolean => mission.classes.length === 0 || mission.classes.includes(ship.class);

/** Ships the pilot owns that this mission accepts, the active one first. */
export function choices(career: Career, mission: MissionDef): OwnedShip[] {
  const active = activeShip(career);
  return [active, ...career.ships.filter((s) => s !== active)].filter((s) => allowed(mission, ships.get(s.ship)));
}

/** What the pilot will fly: one of their own, or the ship the mission lends them. */
export function shipFor(career: Career, mission: MissionDef, owned: OwnedShip | null): ShipDef {
  if (owned) return fit(ships.get(owned.ship), owned.loadout).ship;
  const lent = ships.get(mission.issue ?? activeShip(career).ship);
  return fit(lent, stockLoadout(lent)).ship;
}

export const missionSortie = (career: Career, mission: MissionDef, owned: OwnedShip | null): Sortie => ({
  sector: mission.sector, ship: shipFor(career, mission, owned), difficulty: career.difficulty,
  assignment: { mission, roster: { absent: absent(career) } },
});
