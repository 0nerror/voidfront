import {
  BufferGeometry,
  Float32BufferAttribute,
  Matrix4,
  ShapeUtils,
  Vector2,
  Vector3,
} from 'three';
import { encodePaint, type Paint } from './surface';

/** Triangle soup: xyz per vertex, three vertices per triangle. */
export type Soup = number[];
export type Ring = Vector3[];

const push = (out: Soup, ...points: Vector3[]): void => {
  for (const p of points) out.push(p.x, p.y, p.z);
};

const quad = (out: Soup, a: Vector3, b: Vector3, c: Vector3, d: Vector3): void => {
  push(out, a, b, c);
  push(out, a, c, d);
};

export function signedVolume(soup: Soup): number {
  let v = 0;
  for (let i = 0; i < soup.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = soup.slice(i, i + 9) as [
      number, number, number, number, number, number, number, number, number,
    ];
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return v / 6;
}

export function flip(soup: Soup): Soup {
  const out = soup.slice();
  for (let i = 0; i < out.length; i += 9) {
    for (let k = 0; k < 3; k++) {
      const t = out[i + 3 + k]!;
      out[i + 3 + k] = out[i + 6 + k]!;
      out[i + 6 + k] = t;
    }
  }
  return out;
}

/** Closed solids can be authored with any winding; this makes them face outward. */
export const outward = (soup: Soup): Soup => (signedVolume(soup) < 0 ? flip(soup) : soup);

// ---------------------------------------------------------------------------- primitives

/** Skin a sequence of equal-length closed rings and cap both ends. */
export function loft(rings: Ring[], caps = true): Soup {
  const out: Soup = [];
  const n = rings[0]?.length ?? 0;
  if (rings.length < 2 || n < 3) throw new Error('loft needs at least two rings of three points');
  for (let r = 0; r < rings.length - 1; r++) {
    const a = rings[r]!;
    const b = rings[r + 1]!;
    if (a.length !== n || b.length !== n) throw new Error('loft rings must have equal point counts');
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      quad(out, a[i]!, b[i]!, b[j]!, a[j]!);
    }
  }
  if (caps) {
    const first = rings[0]!;
    const last = rings[rings.length - 1]!;
    for (const [ring, reverse] of [[first, false], [last, true]] as const) {
      const centre = ring.reduce((s, p) => s.add(p), new Vector3()).divideScalar(n);
      for (let i = 0; i < n; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % n]!;
        if (reverse) push(out, centre, b, a);
        else push(out, centre, a, b);
      }
    }
  }
  return caps ? outward(out) : out;
}

/** Closed cross-section in the XY plane. `chamfer` cuts the corners; `n`-gon when round. */
export function rectRing(w: number, h: number, chamfer: number, z: number, x = 0, y = 0): Ring {
  const a = w / 2;
  const b = h / 2;
  const c = Math.min(chamfer, a * 0.99, b * 0.99);
  return [
    [a - c, b], [a, b - c], [a, -b + c], [a - c, -b],
    [-a + c, -b], [-a, -b + c], [-a, b - c], [-a + c, b],
  ].map(([px, py]) => new Vector3(x + px!, y + py!, z));
}

export function circleRing(radius: number, z: number, segments: number, x = 0, y = 0, phase = 0): Ring {
  return Array.from({ length: segments }, (_, i) => {
    const t = phase + (i / segments) * Math.PI * 2;
    return new Vector3(x + Math.cos(t) * radius, y + Math.sin(t) * radius, z);
  });
}

/** Box centred on the origin with optionally chamfered long edges and taper toward +Z. */
export function block(w: number, h: number, d: number, chamfer = 0, taper = 1): Soup {
  const ring = (k: number, z: number): Ring =>
    chamfer > 0
      ? rectRing(w * k, h * k, chamfer * k, z)
      : [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([x, y]) => new Vector3((x! * w * k) / 2, (y! * h * k) / 2, z));
  return loft([ring(1, -d / 2), ring(taper, d / 2)]);
}

/** Solid of revolution about Z. Profile entries are [radius, z]. */
export function lathe(profile: ReadonlyArray<readonly [number, number]>, segments: number, caps = true): Soup {
  return loft(profile.map(([r, z]) => circleRing(Math.max(r, 1e-4), z, segments, 0, 0, Math.PI / segments)), caps);
}

/** Bevelled plate. Outline is in XZ, thickness rises along +Y, the top face is inset. */
export function plate(outline: ReadonlyArray<readonly [number, number]>, thickness: number, bevel: number): Soup {
  let pts = outline.map(([x, z]) => new Vector2(x, z));
  if (ShapeUtils.area(pts) < 0) pts = pts.reverse();
  const n = pts.length;
  const inset = pts.map((p, i) => {
    const prev = pts[(i + n - 1) % n]!;
    const next = pts[(i + 1) % n]!;
    const e1 = p.clone().sub(prev).normalize();
    const e2 = next.clone().sub(p).normalize();
    const n1 = new Vector2(-e1.y, e1.x);
    const n2 = new Vector2(-e2.y, e2.x);
    const m = n1.add(n2).normalize();
    const k = Math.min(3, 1 / Math.max(0.2, m.dot(n2)));
    return p.clone().addScaledVector(m, bevel * k);
  });
  const at = (p: Vector2, y: number) => new Vector3(p.x, y, p.y);
  const out: Soup = [];
  const y1 = Math.max(thickness - bevel, thickness * 0.3);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    quad(out, at(pts[i]!, 0), at(pts[i]!, y1), at(pts[j]!, y1), at(pts[j]!, 0));
    quad(out, at(pts[i]!, y1), at(inset[i]!, thickness), at(inset[j]!, thickness), at(pts[j]!, y1));
  }
  for (const [a, b, c] of ShapeUtils.triangulateShape(pts, []) as [number, number, number][]) {
    push(out, at(inset[a]!, thickness), at(inset[c]!, thickness), at(inset[b]!, thickness));
    push(out, at(pts[a]!, 0), at(pts[b]!, 0), at(pts[c]!, 0));
  }
  return outward(out);
}

/** Round bar between two points. */
export function rod(a: Vector3, b: Vector3, radius: number, segments = 6, endRadius = radius): Soup {
  const dir = b.clone().sub(a);
  const len = dir.length();
  dir.normalize();
  const up = Math.abs(dir.y) < 0.95 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
  const x = new Vector3().crossVectors(up, dir).normalize();
  const y = new Vector3().crossVectors(dir, x);
  const m = new Matrix4().makeBasis(x, y, dir).setPosition(a);
  return transform(loft([circleRing(radius, 0, segments), circleRing(endRadius, len, segments)]), m);
}

export function transform(soup: Soup, m: Matrix4): Soup {
  const out: Soup = new Array<number>(soup.length);
  const v = new Vector3();
  for (let i = 0; i < soup.length; i += 3) {
    v.set(soup[i]!, soup[i + 1]!, soup[i + 2]!).applyMatrix4(m);
    out[i] = v.x;
    out[i + 1] = v.y;
    out[i + 2] = v.z;
  }
  return m.determinant() < 0 ? flip(out) : out;
}

// ------------------------------------------------------------------------ surface bodies

/**
 * A lofted body that can also be sampled as a surface, so armour plates, stripes and
 * greebles can be laid ON it and follow its curvature exactly.
 * `s` runs along the ring list (0..rings-1); `u` runs around the ring (0..points).
 */
export class Body {
  constructor(readonly rings: Ring[]) {}

  /** Bilaterally symmetric hull from half-profiles [x, y] listed top centre to bottom centre. */
  static fromHalfProfiles(stations: ReadonlyArray<{ z: number; half: ReadonlyArray<readonly [number, number]> }>): Body {
    return new Body(
      stations.map(({ z, half }) => {
        const right = half.map(([x, y]) => new Vector3(x, y, z));
        const left = half
          .slice(1, -1)
          .reverse()
          .map(([x, y]) => new Vector3(-x, y, z));
        return [...right, ...left];
      }),
    );
  }

  solid(): Soup {
    return loft(this.rings);
  }

  point(s: number, u: number): Vector3 {
    const n = this.rings[0]!.length;
    const r = Math.min(Math.max(s, 0), this.rings.length - 1);
    const r0 = Math.min(Math.floor(r), this.rings.length - 2);
    const uu = ((u % n) + n) % n;
    const i = Math.floor(uu) % n;
    const j = (i + 1) % n;
    const along = (ring: Ring) => ring[i]!.clone().lerp(ring[j]!, uu - Math.floor(uu));
    return along(this.rings[r0]!).lerp(along(this.rings[r0 + 1]!), r - r0);
  }

  normal(s: number, u: number): Vector3 {
    const e = 0.02;
    const last = this.rings.length - 1;
    const ds = this.point(Math.min(s + e, last), u).sub(this.point(Math.max(s - e, 0), u));
    const du = this.point(s, u + e).sub(this.point(s, u - e));
    const n = new Vector3().crossVectors(ds, du).normalize();
    const p = this.point(s, u);
    const ring = this.rings[Math.min(Math.round(s), last)]!;
    const centre = ring.reduce((sum, q) => sum.add(q), new Vector3()).divideScalar(ring.length);
    if (n.dot(p.clone().sub(centre).setZ(0)) < 0) n.negate();
    return n;
  }

  /** Station parameter for a given Z, for bodies whose rings are planar in Z. */
  atZ(z: number): number {
    for (let i = 0; i < this.rings.length - 1; i++) {
      const a = this.rings[i]![0]!.z;
      const b = this.rings[i + 1]![0]!.z;
      if ((z >= a && z <= b) || (z <= a && z >= b)) return i + (z - a) / (b - a || 1);
    }
    return z < this.rings[0]![0]!.z ? 0 : this.rings.length - 1;
  }

  /** Raised, bevelled plate conforming to the body between two stations and two ring params. */
  shell(s0: number, s1: number, u0: number, u1: number, lift: number, bevel: number): Soup {
    const breaks = (a: number, b: number): number[] => {
      const list = [a];
      for (let k = Math.floor(a) + 1; k < b; k++) if (k - a > 0.02 && b - k > 0.02) list.push(k);
      list.push(b);
      return list;
    };
    const lenS = this.point(s0, (u0 + u1) / 2).distanceTo(this.point(s1, (u0 + u1) / 2));
    const lenU = this.point((s0 + s1) / 2, u0).distanceTo(this.point((s0 + s1) / 2, u1));
    const bs = Math.min(0.3, bevel / Math.max(lenS, 1e-3)) * (s1 - s0);
    const bu = Math.min(0.3, bevel / Math.max(lenU, 1e-3)) * (u1 - u0);
    const inner = { s: breaks(s0 + bs, s1 - bs), u: breaks(u0 + bu, u1 - bu) };
    const top = (s: number, u: number) => this.point(s, u).addScaledVector(this.normal(s, u), lift);
    const base = (s: number, u: number) => this.point(s, u).addScaledVector(this.normal(s, u), -lift * 0.4);
    const out: Soup = [];
    const grid = inner.s.map((s) => inner.u.map((u) => top(s, u)));
    for (let a = 0; a < inner.s.length - 1; a++)
      for (let b = 0; b < inner.u.length - 1; b++)
        quad(out, grid[a]![b]!, grid[a + 1]![b]!, grid[a + 1]![b + 1]!, grid[a]![b + 1]!);
    // Bevelled border walk: inner grid edge -> outer footprint on the hull
    const S = inner.s.length - 1;
    const U = inner.u.length - 1;
    const loop: Array<[number, number]> = [];
    for (let b = 0; b <= U; b++) loop.push([0, b]);
    for (let a = 1; a <= S; a++) loop.push([a, U]);
    for (let b = U - 1; b >= 0; b--) loop.push([S, b]);
    for (let a = S - 1; a >= 1; a--) loop.push([a, 0]);
    const outer = loop.map(([a, b]) =>
      base(a === 0 ? s0 : a === S ? s1 : inner.s[a]!, b === 0 ? u0 : b === U ? u1 : inner.u[b]!),
    );
    for (let k = 0; k < loop.length; k++) {
      const m = (k + 1) % loop.length;
      const [a0, b0] = loop[k]!;
      const [a1, b1] = loop[m]!;
      quad(out, grid[a0]![b0]!, grid[a1]![b1]!, outer[m]!, outer[k]!);
    }
    // Orientation: compare the first face with the hull normal
    const mid = this.normal((s0 + s1) / 2, (u0 + u1) / 2);
    const a = new Vector3().fromArray(out, 0);
    const b = new Vector3().fromArray(out, 3);
    const c = new Vector3().fromArray(out, 6);
    return b.sub(a).cross(c.sub(a)).dot(mid) < 0 ? flip(out) : out;
  }
}

// --------------------------------------------------------------------------- accumulator

const MIRROR = new Matrix4().makeScale(-1, 1, 1);

/** Collects painted parts and bakes them to one draw call with crease-aware normals. */
export class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly slots: number[] = [];

  /** `crease` in degrees: edges sharper than this stay hard. */
  add(soup: Soup, p: Paint, options: { at?: Matrix4; crease?: number; mirror?: boolean } = {}): this {
    const placed = options.at ? transform(soup, options.at) : soup;
    this.append(placed, p, options.crease ?? 28);
    if (options.mirror) this.append(transform(placed, MIRROR), p, options.crease ?? 28);
    return this;
  }

  get triangleCount(): number {
    return this.positions.length / 9;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normals, 3));
    g.setAttribute('aSlot', new Float32BufferAttribute(this.slots, 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }

  private append(soup: Soup, p: Paint, crease: number): void {
    const { positions, normals } = creaseNormals(soup, crease);
    const code = encodePaint(p);
    for (const v of positions) this.positions.push(v);
    for (const v of normals) this.normals.push(v);
    for (let i = 0; i < positions.length / 3; i++) this.slots.push(code);
  }
}

/** Smooth across shallow edges, split across sharp ones. Drops degenerate triangles. */
export function creaseNormals(soup: Soup, creaseDegrees: number): { positions: number[]; normals: number[] } {
  const cosLimit = Math.cos((creaseDegrees * Math.PI) / 180);
  const faces: Array<{ v: [Vector3, Vector3, Vector3]; n: Vector3; area: number }> = [];
  for (let i = 0; i < soup.length; i += 9) {
    const a = new Vector3().fromArray(soup, i);
    const b = new Vector3().fromArray(soup, i + 3);
    const c = new Vector3().fromArray(soup, i + 6);
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    const area = n.length();
    if (area < 1e-9) continue;
    faces.push({ v: [a, b, c], n: n.divideScalar(area), area });
  }
  const key = (v: Vector3) => `${Math.round(v.x * 2000)},${Math.round(v.y * 2000)},${Math.round(v.z * 2000)}`;
  const shared = new Map<string, number[]>();
  faces.forEach((f, i) => {
    for (const v of f.v) {
      const k = key(v);
      const list = shared.get(k);
      if (list) list.push(i);
      else shared.set(k, [i]);
    }
  });
  const positions: number[] = [];
  const normals: number[] = [];
  const sum = new Vector3();
  for (const f of faces) {
    for (const v of f.v) {
      sum.set(0, 0, 0);
      for (const i of shared.get(key(v))!) {
        const other = faces[i]!;
        if (other.n.dot(f.n) >= cosLimit) sum.addScaledVector(other.n, other.area);
      }
      sum.normalize();
      positions.push(v.x, v.y, v.z);
      normals.push(sum.x, sum.y, sum.z);
    }
  }
  return { positions, normals };
}

// ------------------------------------------------------------------------------- helpers

export const at = (x: number, y: number, z: number): Matrix4 => new Matrix4().makeTranslation(x, y, z);

export function place(
  x: number,
  y: number,
  z: number,
  rot: { x?: number; y?: number; z?: number } = {},
  scale = 1,
): Matrix4 {
  const m = new Matrix4().makeTranslation(x, y, z);
  if (rot.y) m.multiply(new Matrix4().makeRotationY(rot.y));
  if (rot.x) m.multiply(new Matrix4().makeRotationX(rot.x));
  if (rot.z) m.multiply(new Matrix4().makeRotationZ(rot.z));
  if (scale !== 1) m.multiply(new Matrix4().makeScale(scale, scale, scale));
  return m;
}
