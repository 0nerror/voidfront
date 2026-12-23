import { Matrix4, Ray, Vector3 } from 'three';
import type { CapitalShape, FighterShape } from '@/data/shapes';
import { TriangleBvh } from '../../physics/TriangleBvh';
import { at, block, Body, lathe, MeshBuilder, rod, type Ring } from '../MeshBuilder';
import type { EngineNozzle, Hardpoint, ShipModel } from '../ShipModel';
import { paint, type Paint } from '../surface';

export const v = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);
export const AHEAD = v(0, 0, -1);

export type Placed = { at: readonly [number, number, number]; single?: boolean };
/** Mirrored parts sit to starboard in the data; the builder adds the other one. */
export const paired = (p: Placed): boolean => p.at[0] !== 0 && !p.single;

/** Wing section with a sharp leading edge. Six points, so creases fall along the span. */
export const blade = (x: number, y: number, z: number, chord: number, thick: number): Ring =>
  ([[0, -0.05], [0.24, 0.5], [0.68, 0.4], [1, 0], [0.68, -0.4], [0.24, -0.5]] as const).map(([c, t]) => v(x, y + t * thick, z + c * chord));

/** Smooth teardrop section for hulls that were grown, not built. */
export const leaf = (x: number, y: number, z: number, chord: number, thick: number, n = 10): Ring =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const c = 0.5 - Math.cos(a) * 0.5;
    return v(x, y + Math.sin(a) * thick * 0.5 * (1 - 0.35 * c), z + c * chord);
  });

export function cone(b: MeshBuilder, x: number, y: number, z: number, r: number, bell: Paint, rim: Paint, mirror: boolean, sides = 14): void {
  const place = at(x, y, z);
  b.add(lathe([[r * 0.92, -r * 0.5], [r * 1.04, -r * 0.2], [r * 1.02, r * 0.75], [r * 0.84, r * 0.85], [r * 0.78, 0]], sides, false), bell, { at: place, mirror });
  b.add(lathe([[r * 1.0, r * 0.42], [r * 1.12, r * 0.48], [r * 1.12, r * 0.64], [r * 1.0, r * 0.7]], sides), rim, { at: place, mirror });
  b.add(lathe([[r * 0.8, 0], [r * 0.45, r * 0.12], [0.02, r * 0.18]], sides), paint('glow'), { at: place, mirror });
}

export function barrel(b: MeshBuilder, x: number, y: number, z: number, length: number, r: number, steel: Paint, collar: Paint, mirror: boolean): void {
  // z is the muzzle
  b.add(rod(v(x, y, z + length), v(x, y, z), r, 8, r * 0.8), steel, { mirror });
  b.add(rod(v(x, y, z + length), v(x, y, z + length * 0.45), r * 1.9, 8, r * 1.5), paint('trim', 'panels'), { mirror });
  b.add(rod(v(x, y, z + r * 3), v(x, y, z), r * 1.35, 8, r * 1.2), collar, { mirror });
}

export function rail(b: MeshBuilder, x: number, y: number, z: number, size: number, tip: Paint, body: Paint, mirror: boolean): void {
  const s = size;
  b.add(rod(v(x, y, z + 1.3 * s), v(x, y, z - 1.1 * s), 0.13 * s, 8), body, { mirror });
  b.add(lathe([[0.01, -0.45 * s], [0.1 * s, -0.18 * s], [0.13 * s, 0.05 * s]], 8), tip, { at: at(x, y, z - 1.1 * s), mirror });
  b.add(block(0.08 * s, 0.34 * s, 0.9 * s, 0.03), paint('trim'), { at: at(x, y + 0.24 * s, z), mirror });
  for (const a of [0, 1]) b.add(block(a ? 0.5 * s : 0.03, a ? 0.03 : 0.5 * s, 0.34 * s, 0.01, 0.6), body, { at: at(x, y, z + 1.15 * s), mirror });
}

const SIDES = [['r', 1], ['l', -1]] as const;

export function fighterModel(b: MeshBuilder, shape: FighterShape): ShipModel {
  const hardpoints: Hardpoint[] = [];
  const add = (kind: 'gun' | 'missile', id: string, x: number, y: number, z: number, both: boolean) => {
    for (const [s, k] of both ? SIDES : ([['', 1]] as const)) hardpoints.push({ id: `${id}${s}`, kind, position: v(x * k, y, z), direction: AHEAD.clone() });
  };
  shape.guns.forEach((g, i) => add('gun', `gun-${i}`, g.at[0], g.at[1], g.at[2], g.at[0] !== 0));
  shape.rails.forEach((r, i) => add('missile', `rail-${i}`, r.at[0], r.at[1], r.at[2] - 1.4 * r.size, r.at[0] !== 0));
  const geometry = b.build();
  const { canopy } = shape;
  return { geometry, hardpoints, nozzles: nozzlesOf(shape), cockpit: v(0, canopy.y + canopy.height * 0.85, canopy.z), bounds: geometry.boundingBox!.clone() };
}

/** Plume sizes are relative to the first engine. */
export function nozzlesOf(shape: FighterShape | CapitalShape): EngineNozzle[] {
  const base = shape.engines[0]!.radius;
  return shape.engines.flatMap(({ at: [x, y, z], radius }) =>
    (x === 0 ? [1] : [1, -1]).map((k) => ({ position: v(x * k, y, z + radius * 0.7), scale: radius / base })),
  );
}

export function capitalModel(b: MeshBuilder, shape: CapitalShape): ShipModel {
  const geometry = b.build();
  const tree = new TriangleBvh(geometry);
  const hit = { normal: new Vector3(), distance: 0 };
  const hardpoints = shape.turrets.map((t): Hardpoint => {
    const a = (t.angle * Math.PI) / 180;
    const up = v(Math.sin(a), Math.cos(a), 0);
    const far = tree.radius * 1.2;
    const ray = new Ray(up.clone().multiplyScalar(far).setZ(t.z), up.clone().negate());
    const distance = tree.raycast(ray, far, hit) ? hit.distance : far - shape.height;
    return { id: t.id, kind: 'turret', position: ray.at(distance, new Vector3()), direction: AHEAD.clone(), up, size: t.size };
  });
  const bridge = shape.bridge;
  return {
    geometry, hardpoints, nozzles: nozzlesOf(shape),
    cockpit: v(0, bridge ? shape.height + bridge.height : shape.height, bridge?.z ?? 0),
    bounds: geometry.boundingBox!.clone(),
  };
}

/** Lay the same plate on both flanks of a symmetric body whose ring has `n` points. */
export function plates(b: MeshBuilder, body: Body, n: number) {
  return (s0: number, s1: number, u0: number, u1: number, lift: number, bevel: number, p: Paint, crease = 22): void => {
    b.add(body.shell(s0, s1, u0, u1, lift, bevel), p, { crease });
    b.add(body.shell(s0, s1, n - u1, n - u0, lift, bevel), p, { crease });
  };
}

export const rotY = (a: number): Matrix4 => new Matrix4().makeRotationY(a);
export const rotX = (a: number): Matrix4 => new Matrix4().makeRotationX(a);
export const rotZ = (a: number): Matrix4 => new Matrix4().makeRotationZ(a);
