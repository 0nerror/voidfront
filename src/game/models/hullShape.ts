import { Vector3 } from 'three';
import { TriangleBvh } from '../physics/TriangleBvh';
import type { ShipModel } from './ShipModel';

export interface HullSphere {
  at: Vector3;
  radius: number;
}

const trees = new WeakMap<ShipModel, TriangleBvh>();
const slices = new WeakMap<ShipModel, HullSphere[]>();
const fits = new WeakMap<ShipModel, HullSphere[]>();

const cached = <T>(store: WeakMap<ShipModel, T>, model: ShipModel, make: () => T): T => {
  let value = store.get(model);
  if (!value) store.set(model, (value = make()));
  return value;
};

/** The exact hull, built once per model and shared by every ship that uses it. */
export const hullTree = (model: ShipModel): TriangleBvh => cached(trees, model, () => new TriangleBvh(model.geometry));

/** Spheres strung along a large hull: rough, but enough for pilots to steer round it. */
export const hullSlices = (model: ShipModel): HullSphere[] => cached(slices, model, () => {
  const { min, max } = model.bounds;
  const length = max.z - min.z;
  const count = Math.max(1, Math.round(length / Math.max(30, Math.min(max.x - min.x, max.y - min.y) * 0.8)));
  const boxes = Array.from({ length: count }, () => ({ lo: new Vector3(Infinity, Infinity, Infinity), hi: new Vector3(-Infinity, -Infinity, -Infinity) }));
  const p = model.geometry.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const box = boxes[Math.min(count - 1, Math.max(0, Math.floor(((v.z - min.z) / length) * count)))]!;
    box.lo.min(v);
    box.hi.max(v);
  }
  return boxes.filter((b) => b.hi.x > b.lo.x).map(({ lo, hi }) => ({
    at: lo.clone().add(hi).multiplyScalar(0.5),
    radius: Math.max(hi.x - lo.x, hi.y - lo.y, length / count) * 0.5,
  }));
});

/**
 * A handful of spheres for a fighter: four down the fuselage, two on each wing. Measured from
 * the triangles, so a hit registers where there is something to hit.
 */
export const fitSpheres = (model: ShipModel): HullSphere[] => cached(fits, model, () => {
  const { min, max } = model.bounds;
  const core = Math.max(max.x, -min.x) * 0.3;
  const length = max.z - min.z;
  const cells = new Map<string, { sum: Vector3; area: number; spread: number; n: Vector3[] }>();
  const p = model.geometry.getAttribute('position');
  const [a, b, c, mid] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    mid.copy(a).add(b).add(c).divideScalar(3);
    const area = b.clone().sub(a).cross(c.clone().sub(a)).length();
    const wing = Math.abs(mid.x) > core;
    const key = wing ? `${Math.sign(mid.x)}:${Math.abs(mid.x) > core * 2.1 ? 1 : 0}` : `c${Math.min(3, Math.floor(((mid.z - min.z) / length) * 4))}`;
    let cell = cells.get(key);
    if (!cell) cells.set(key, (cell = { sum: new Vector3(), area: 0, spread: 0, n: [] }));
    cell.sum.addScaledVector(mid, area);
    cell.area += area;
    cell.n.push(mid.clone().setLength(mid.length()));
  }
  return [...cells.values()].filter((cell) => cell.area > 0.5).map((cell) => {
    const at = cell.sum.divideScalar(cell.area);
    const reach = cell.n.map((q) => q.distanceTo(at)).sort((x, y) => x - y);
    return { at, radius: Math.min(length * 0.16, Math.max(0.8, reach[Math.floor(reach.length * 0.5)]!)) };
  });
});
