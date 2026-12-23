import { Vector3 } from 'three';
import type { SectorDef } from '@/data/schemas';
import { poseOf } from '../flight/NavCourse';
import type { FlightSim } from '../flight/FlightSim';
import type { ShipModel } from '../models/ShipModel';
import { TriangleBvh } from '../physics/TriangleBvh';
import { RockField } from './RockField';

/** Fill a sim's collision world from its sector. `modelOf` maps a placed ship to its model. */
export function buildSectorWorld(sim: FlightSim, modelOf: (ship: SectorDef['ships'][number]) => ShipModel): RockField {
  const { sector, world } = sim;
  const hulls = new Map<ShipModel, TriangleBvh>();
  const spheres: Array<{ c: Vector3; r: number }> = [{ c: sim.spawn.position, r: 60 }];
  for (const placed of sector.ships) {
    const model = modelOf(placed);
    const shape = hulls.get(model) ?? new TriangleBvh(model.geometry);
    hulls.set(model, shape);
    const position = new Vector3().fromArray(placed.position);
    world.add({ shape, position, quaternion: poseOf(placed.rotationDeg), scale: 1 });
    spheres.push({ c: position, r: shape.radius });
  }
  const rocks = new RockField(sector.belts, { path: sim.line(), radius: sector.course.clearance, spheres });
  rocks.addTo(world);
  return rocks;
}
