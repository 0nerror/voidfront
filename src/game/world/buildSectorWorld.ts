import { Vector3 } from 'three';
import { ships } from '@/data/registry';
import type { ShipDef } from '@/data/schemas';
import { poseOf } from '../flight/NavCourse';
import type { ShipModel } from '../models/ShipModel';
import { hullTree } from '../models/hullShape';
import type { SectorSim } from '../sector/SectorSim';
import { RockField } from './RockField';

const START_CLEARANCE = 60;
const DEFAULT_LANE = 40;

/** Fill a sim's collision world from its sector: placed ships first, then rocks around them. */
export function buildSectorWorld(sim: SectorSim, modelOf: (ship: ShipDef) => ShipModel): RockField {
  const { sector, world } = sim;
  const spheres: Array<{ c: Vector3; r: number }> = [{ c: sim.spawn.position, r: START_CLEARANCE }];
  for (const placed of sector.ships) {
    const model = modelOf(ships.get(placed.ship));
    const shape = hullTree(model);
    const position = new Vector3().fromArray(placed.position);
    world.add({ shape, position, quaternion: poseOf(placed.rotationDeg), scale: 1 });
    spheres.push({ c: position, r: shape.radius });
  }
  spheres.push(...lanes(sim, modelOf));
  const rocks = new RockField(sector.belts, { path: sim.line(), radius: sector.course?.clearance ?? DEFAULT_LANE, spheres });
  rocks.addTo(world);
  return rocks;
}

/** Room for a mission's large ships: where they start, where they sail, and where the player is sent. */
function lanes(sim: SectorSim, modelOf: (ship: ShipDef) => ShipModel): Array<{ c: Vector3; r: number }> {
  const def = sim.assignment?.mission;
  if (!def) return [];
  const list: Array<{ c: Vector3; r: number }> = [];
  for (const unit of def.units) {
    if (!Array.isArray(unit.at)) continue;
    const ship = ships.get(unit.ship);
    const r = ship.collision.kind === 'mesh' ? hullTree(modelOf(ship)).radius + 40 : 50;
    const points = [new Vector3().fromArray(unit.at), ...(unit.order.kind === 'sail' ? unit.order.path.map((p) => new Vector3().fromArray(p)) : [])];
    points.forEach((point, i) => {
      list.push({ c: point, r });
      const next = points[i + 1];
      if (!next) return;
      const hops = Math.ceil(point.distanceTo(next) / r);
      for (let k = 1; k < hops; k++) list.push({ c: point.clone().lerp(next, k / hops), r });
    });
  }
  for (const o of def.objectives) if (o.kind === 'reach') list.push({ c: new Vector3().fromArray(o.at), r: Math.min(o.radius, 200) });
  return list;
}
