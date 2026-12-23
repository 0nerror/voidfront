import { Vector3 } from 'three';
import { ships } from '@/data/registry';
import type { ShipDef } from '@/data/schemas';
import { poseOf } from '../flight/NavCourse';
import type { ShipModel } from '../models/ShipModel';
import { TriangleBvh } from '../physics/TriangleBvh';
import type { SectorSim } from '../sector/SectorSim';
import { RockField } from './RockField';

const START_CLEARANCE = 60;
const DEFAULT_LANE = 40;

/** Fill a sim's collision world from its sector: placed ships first, then rocks around them. */
export function buildSectorWorld(sim: SectorSim, modelOf: (ship: ShipDef) => ShipModel): RockField {
  const { sector, world } = sim;
  const hulls = new Map<ShipModel, TriangleBvh>();
  const spheres: Array<{ c: Vector3; r: number }> = [{ c: sim.spawn.position, r: START_CLEARANCE }];
  for (const placed of sector.ships) {
    const model = modelOf(ships.get(placed.ship));
    const shape = hulls.get(model) ?? new TriangleBvh(model.geometry);
    hulls.set(model, shape);
    const position = new Vector3().fromArray(placed.position);
    world.add({ shape, position, quaternion: poseOf(placed.rotationDeg), scale: 1 });
    spheres.push({ c: position, r: shape.radius });
  }
  const rocks = new RockField(sector.belts, { path: sim.line(), radius: sector.course?.clearance ?? DEFAULT_LANE, spheres });
  rocks.addTo(world);
  return rocks;
}
