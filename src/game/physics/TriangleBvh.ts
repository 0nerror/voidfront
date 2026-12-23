import { Ray, Triangle, Vector3, type BufferGeometry } from 'three';

export interface BvhHit {
  point: Vector3;
  distance: number;
}

export interface BvhRayHit {
  normal: Vector3;
  distance: number;
}

const LEAF = 8;

/**
 * Bounding-volume tree over a mesh, answering "closest surface point within r". Exact
 * triangles mean a pilot can thread any gap that looks threadable, on any model we load.
 */
export class TriangleBvh {
  readonly radius: number;
  private readonly tris: Float32Array;
  /** min xyz, max xyz per node */
  private readonly bounds: number[] = [];
  /** Leaf: [first, count]. Branch: [right child, 0]; the left child is always node + 1. */
  private readonly links: number[] = [];
  private readonly stack: number[] = [];
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly c = new Vector3();
  private readonly t = new Triangle(this.a, this.b, this.c);
  private readonly p = new Vector3();

  constructor(geometry: BufferGeometry) {
    const source = geometry.index ? geometry.toNonIndexed() : geometry;
    const p = source.getAttribute('position').array;
    const count = Math.floor(p.length / 9);
    const centre = new Float32Array(count * 3);
    let far = 0;
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 3; k++) centre[i * 3 + k] = (p[i * 9 + k]! + p[i * 9 + 3 + k]! + p[i * 9 + 6 + k]!) / 3;
    }
    for (let i = 0; i < p.length; i += 3) far = Math.max(far, Math.hypot(p[i]!, p[i + 1]!, p[i + 2]!));
    this.radius = far;

    const order = Uint32Array.from({ length: count }, (_, i) => i);
    const build = (first: number, n: number): void => {
      const node = this.links.length / 2;
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      for (let i = first; i < first + n; i++) {
        const o = order[i]! * 9;
        for (let v = 0; v < 9; v++) {
          const value = p[o + v]!;
          const k = v % 3;
          if (value < lo[k]!) lo[k] = value;
          if (value > hi[k]!) hi[k] = value;
        }
      }
      this.bounds.push(...lo, ...hi);
      if (n <= LEAF) {
        this.links.push(first, n);
        return;
      }
      this.links.push(0, 0);
      const size = [0, 1, 2].map((k) => hi[k]! - lo[k]!);
      const axis = size.indexOf(Math.max(...size));
      order.subarray(first, first + n).sort((x, y) => centre[x * 3 + axis]! - centre[y * 3 + axis]!);
      const half = n >> 1;
      build(first, half);
      this.links[node * 2] = this.links.length / 2;
      build(first + half, n - half);
    };
    build(0, count);

    this.tris = new Float32Array(count * 9);
    order.forEach((t, i) => {
      for (let v = 0; v < 9; v++) this.tris[i * 9 + v] = p[t * 9 + v]!;
    });
    if (source !== geometry) source.dispose();
  }

  /** Closest point on the surface to `at`, if nearer than `range`. Writes into `out`. */
  closest(at: Vector3, range: number, out: BvhHit): boolean {
    let best = range * range;
    let found = false;
    const { stack, links, bounds, tris } = this;
    stack.length = 0;
    stack.push(0);
    while (stack.length > 0) {
      const node = stack.pop()!;
      const o = node * 6;
      const dx = Math.max(bounds[o]! - at.x, 0, at.x - bounds[o + 3]!);
      const dy = Math.max(bounds[o + 1]! - at.y, 0, at.y - bounds[o + 4]!);
      const dz = Math.max(bounds[o + 2]! - at.z, 0, at.z - bounds[o + 5]!);
      if (dx * dx + dy * dy + dz * dz >= best) continue;
      const n = links[node * 2 + 1]!;
      if (n === 0) {
        stack.push(links[node * 2]!, node + 1);
        continue;
      }
      const first = links[node * 2]!;
      for (let i = first; i < first + n; i++) {
        this.a.fromArray(tris, i * 9);
        this.b.fromArray(tris, i * 9 + 3);
        this.c.fromArray(tris, i * 9 + 6);
        this.t.closestPointToPoint(at, this.p);
        const d = this.p.distanceToSquared(at);
        if (d < best) {
          best = d;
          out.point.copy(this.p);
          found = true;
        }
      }
    }
    if (found) out.distance = Math.sqrt(best);
    return found;
  }

  /** Nearest surface along a ray within `range`. `out.normal` faces the ray's origin. */
  raycast(ray: Ray, range: number, out: BvhRayHit): boolean {
    let best = range;
    let found = false;
    const { stack, links, bounds, tris } = this;
    const o = ray.origin;
    const ix = 1 / ray.direction.x;
    const iy = 1 / ray.direction.y;
    const iz = 1 / ray.direction.z;
    stack.length = 0;
    stack.push(0);
    while (stack.length > 0) {
      const node = stack.pop()!;
      const k = node * 6;
      const x0 = (bounds[k]! - o.x) * ix;
      const x1 = (bounds[k + 3]! - o.x) * ix;
      const y0 = (bounds[k + 1]! - o.y) * iy;
      const y1 = (bounds[k + 4]! - o.y) * iy;
      const z0 = (bounds[k + 2]! - o.z) * iz;
      const z1 = (bounds[k + 5]! - o.z) * iz;
      const enter = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), 0);
      const leave = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1), best);
      if (enter > leave) continue;
      const n = links[node * 2 + 1]!;
      if (n === 0) {
        stack.push(links[node * 2]!, node + 1);
        continue;
      }
      const first = links[node * 2]!;
      for (let i = first; i < first + n; i++) {
        this.a.fromArray(tris, i * 9);
        this.b.fromArray(tris, i * 9 + 3);
        this.c.fromArray(tris, i * 9 + 6);
        if (!ray.intersectTriangle(this.a, this.b, this.c, false, this.p)) continue;
        const d = this.p.distanceTo(o);
        if (d >= best) continue;
        best = d;
        found = true;
        this.t.getNormal(out.normal);
      }
    }
    if (!found) return false;
    out.distance = best;
    if (out.normal.dot(ray.direction) > 0) out.normal.negate();
    return true;
  }
}
