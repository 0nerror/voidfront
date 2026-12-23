import type { CapitalShape, FighterShape } from '@/data/shapes';
import { Random } from '../../core/random';
import { at, block, Body, lathe, loft, MeshBuilder, place, rectRing, rod } from '../MeshBuilder';
import type { ShipModel } from '../ShipModel';
import { paint } from '../surface';
import { barrel, blade, capitalModel, cone, fighterModel, paired, rail, rotX, v } from './common';

/* Kharad: nothing thrown away. Mismatched plates over open frames, and no two sides alike. */

const RUST = paint('primary', 'panels');
const ORANGE = paint('secondary', 'panels');
const YELLOW = paint('accent');
const HAZARD = paint('accent', 'hazard');
const BROWN = paint('trim', 'panels');
const VENT = paint('trim', 'louvers');
const STEEL = paint('metal', 'panels');
const WINDOWS = paint('trim', 'windows');
const SOOT = paint('marking');

const scraps = [RUST, RUST, ORANGE, STEEL, BROWN, HAZARD];

function cage(b: MeshBuilder, x: number, y: number, z0: number, z1: number, w: number, h: number, r: number, bays: number): void {
  const corners = [[-w, -h], [w, -h], [w, h], [-w, h]] as const;
  for (const [cx, cy] of corners) b.add(rod(v(x + cx, y + cy, z0), v(x + cx, y + cy, z1), r, 6), STEEL);
  for (let i = 0; i <= bays; i++) {
    const z = z0 + ((z1 - z0) * i) / bays;
    corners.forEach(([ax, ay], k) => {
      const [bx, by] = corners[(k + 1) % 4]!;
      b.add(rod(v(x + ax, y + ay, z), v(x + bx, y + by, z), r * 0.8, 5), BROWN);
      if (i < bays) b.add(rod(v(x + ax, y + ay, z), v(x + bx, y + by, z + (z1 - z0) / bays), r * 0.55, 5), BROWN);
    });
  }
}

export function kharadFighter(s: FighterShape): ShipModel {
  const b = new MeshBuilder();
  const rng = new Random(s.seed * 77 + 5);
  const { length: L, beam: w, height: h } = s;
  const nose = -L * 0.52;
  const r = (t: number, ww: number, hh: number, x = 0, y = 0) => rectRing(w * 2 * ww, h * 2 * hh, Math.min(w, h) * 0.4 * Math.min(ww, hh), nose + L * t, x * w, y * h);
  const body = new Body([
    r(0, s.nose, 0.34, 0, -0.25), r(0.1, s.nose * 1.25 + 0.05, 0.5, 0, -0.2), r(s.waist * 0.5, 0.7, 0.72, 0.05, -0.05), r(s.waist * 0.85, 0.95, 0.95, 0.06), r(s.waist + 0.08, 1, 1), r(0.84, 0.85, 0.9, -0.05), r(0.93, 0.7, 0.68),
  ]);
  b.add(body.solid(), RUST, { crease: 20 });
  // Patch after patch, never the same twice
  const edge = Math.min(w, h);
  for (let i = 0; i < 26; i++) {
    const s0 = rng.range(0.3, 5.2);
    const u0 = rng.range(0, 12);
    b.add(body.shell(s0, Math.min(5.9, s0 + rng.range(0.4, 1.1)), u0, u0 + rng.range(0.6, 1.8), edge * rng.range(0.03, 0.1), 0.03), rng.pick(scraps), { crease: 20 });
  }
  b.add(body.shell(0.05, 0.8, 5.6, 9.4, edge * 0.05, 0.03), HAZARD, { crease: 20 });

  // Cockpit: a cargo-tug cab with a cage over it
  const c = s.canopy;
  b.add(loft([rectRing(c.width * 1.5, c.height * 0.9, 0.12, c.z - c.length * 0.5, 0, c.y + c.height * 0.2), rectRing(c.width * 2, c.height * 1.5, 0.16, c.z - c.length * 0.1, 0, c.y + c.height * 0.45), rectRing(c.width * 2, c.height * 1.3, 0.16, c.z + c.length * 0.5, 0, c.y + c.height * 0.4)]), paint('glass'), { crease: 14 });
  for (const t of [-0.32, 0, 0.35]) {
    const top = c.y + c.height * (t < -0.2 ? 1.0 : 1.32);
    b.add(rod(v(c.width * 1.08, c.y, c.z + c.length * t), v(c.width * 0.8, top, c.z + c.length * t), 0.05, 6), YELLOW, { mirror: true });
    b.add(rod(v(-c.width * 0.8, top, c.z + c.length * t), v(c.width * 0.8, top, c.z + c.length * t), 0.05, 6), YELLOW);
  }

  s.wings.forEach((g, i) => {
    const [x, y, z] = g.at;
    // Starboard as drawn; port, if there is one, came off something else
    for (const side of paired(g) ? [1, -1] : [1]) {
      const k = side > 0 ? 1 : 0.86 + 0.1 * (i % 2);
      const wing = new Body([0, 0.5, 1].map((t) => blade((x + g.span * k * t) * side, y + g.rise * t * (side > 0 ? 1 : 0.6), z + g.sweep * t * k + (side > 0 ? 0 : 0.3), g.chord * (1 + (g.tip - 1) * t), g.thick * (1 - 0.4 * t))));
      b.add(wing.solid(), side > 0 ? RUST : BROWN, { crease: 18 });
      for (let n = 0; n < 6; n++) {
        const s0 = rng.range(0.1, 1.4);
        const u0 = rng.pick([1.1, 4.1]) + rng.range(0, 0.3);
        b.add(wing.shell(s0, s0 + rng.range(0.25, 0.5), u0, u0 + 0.5, g.thick * rng.range(0.06, 0.16) + 0.02, 0.03), rng.pick(scraps), { crease: 18 });
      }
      b.add(wing.shell(1.7, 1.95, 0.1, 2.9, g.thick * 0.1, 0.02), HAZARD, { crease: 18 });
      b.add(rod(v((x + 0.1) * side, y + h * 0.7, z + g.chord * 0.4), v((x + g.span * 0.6 * k) * side, y + g.rise * 0.6 + g.thick * 0.3, z + g.sweep * 0.6 + g.chord * 0.35), 0.06, 6), STEEL);
    }
  });
  for (const f of s.fins) {
    const [x, y, z] = f.at;
    b.add(loft([0, 1].map((t) => blade(0, 0, z + f.sweep * t, f.chord * (1 - 0.35 * t), 0.2).map((p) => v(x + p.y + f.lean * t, y + f.height * t, p.z)))), rng.pick([ORANGE, RUST]), { mirror: paired(f), crease: 16 });
  }
  for (const p of s.pods) {
    const [x, y, z] = p.at;
    const q = p.radius;
    cage(b, x, y, z - p.length / 2, z + p.length / 2, q, q, q * 0.12, Math.max(2, Math.round(p.length / q / 2)));
    b.add(lathe([[q * 0.4, -p.length * 0.42], [q * 0.82, -p.length * 0.34], [q * 0.82, p.length * 0.34], [q * 0.4, p.length * 0.42]], 12), rng.pick([ORANGE, STEEL, RUST]), { at: at(x, y, z) });
    if (paired(p)) b.add(block(q * 2.2, q * 1.9, p.length * 0.9, q * 0.3), BROWN, { at: at(-x, y, z) });
    b.add(rod(v(0, y * 0.5, z), v(x, y, z), q * 0.3, 6), STEEL, { mirror: paired(p) });
  }
  if (s.dome) {
    const [x, y, z] = s.dome.at;
    const q = s.dome.radius;
    b.add(lathe([[q, q * 0.4], [q * 0.8, q * 0.1], [q * 0.25, -q * 0.06], [0.02, -q * 0.08]], 14, false), STEEL, { at: place(x, y, z, { x: -1.0 }) });
    b.add(lathe([[0.02, -q * 0.12], [q * 0.3, -q * 0.1], [q * 0.98, q * 0.36]], 14, false), RUST, { at: place(x, y, z, { x: -1.0 }) });
    b.add(rod(v(x, y - q * 0.9, z + q * 0.2), v(x, y, z), q * 0.12, 6), YELLOW);
  }
  s.engines.forEach(({ at: [x, y, z], radius: q }, i) => {
    for (const side of x === 0 ? [1] : [1, -1]) {
      b.add(loft([rectRing(q * 1.7, q * 1.7, q * 0.3, z - q * 4, x * side, y), rectRing(q * 2.5, q * 2.4, q * 0.4, z - q * 2.6, x * side, y), rectRing(q * 2.3, q * 2.3, q * 0.4, z - q * 0.6, x * side, y)]), (i + (side > 0 ? 0 : 1)) % 2 ? ORANGE : BROWN, { crease: 20 });
      b.add(block(q * 2.6, q * 1.1, q * 1.2, 0.04), VENT, { at: at(x * side, y, z - q * 1.8) });
      b.add(rod(v(x * side + q * 1.1, y + q * 1.1, z - q * 3.6), v(x * side + q * 1.05, y + q * 1.05, z + q * 0.2), q * 0.16, 6), STEEL);
    }
    cone(b, x, y, z, q, SOOT, STEEL, x !== 0, 10);
  });
  for (const g of s.guns) barrel(b, ...g.at, g.length, g.radius, SOOT, YELLOW, g.at[0] !== 0);
  for (const q of s.rails) rail(b, ...q.at, q.size, YELLOW, STEEL, q.at[0] !== 0);
  return fighterModel(b, s);
}

export function kharadCapital(s: CapitalShape): ShipModel {
  const b = new MeshBuilder();
  const rng = new Random(s.seed * 131 + 9);
  const { length: L, beam: w, height: h } = s;
  const k = Math.min(w, h);
  // A keel of girders with other ships' holds hung from it
  cage(b, 0, 0, -L * 0.46, L * 0.4, w * 0.3, h * 0.3, k * 0.045, Math.round(L / (k * 1.1)));
  b.add(block(w * 0.34, h * 0.34, L * 0.84, k * 0.08), BROWN, { at: at(0, 0, -L * 0.03) });
  const prow = new Body([rectRing(w * 2 * s.nose * 0.7, h * 0.5, k * 0.1, -L / 2, w * 0.1, -h * 0.1), rectRing(w * 2 * s.nose, h * 0.9, k * 0.16, -L * 0.46, w * 0.08, -h * 0.05), rectRing(w * 1.3, h * 1.3, k * 0.24, -L * 0.36, 0, 0), rectRing(w * 1.36, h * 1.35, k * 0.24, -L * 0.25, 0, 0)]);
  b.add(prow.solid(), RUST, { crease: 20 });
  for (let i = 0; i < 16; i++) {
    const s0 = rng.range(0.6, 2.2);
    const u0 = rng.range(0, 12);
    b.add(prow.shell(s0, Math.min(2.95, s0 + rng.range(0.4, 0.9)), u0, u0 + rng.range(0.6, 1.6), k * rng.range(0.03, 0.08), k * 0.02), rng.pick(scraps), { crease: 20 });
  }
  b.add(prow.shell(0.1, 0.9, 5.6, 9.4, k * 0.05, k * 0.02), HAZARD, { crease: 20 });
  let z = -L * 0.22;
  for (let i = 0; z < L * 0.24; i++) {
    const d = L * rng.range(0.07, 0.13);
    for (const [sx, sy] of [[1, 0.2], [-1, -0.1], [0.05, 1], [-0.1, -1]] as const) {
      if (rng.next() < 0.14) continue; // sold, or shot off
      const bw = w * rng.range(0.42, 0.62) * (sx * sx > 0.5 ? 1 : 1.5);
      const bh = h * rng.range(0.5, 0.8);
      const p = at(sx * w * 0.6, sy * h * 0.62, z + d / 2);
      if (rng.next() < 0.24) b.add(lathe([[bh * 0.2, -d * 0.46], [bh * 0.5, -d * 0.38], [bh * 0.5, d * 0.38], [bh * 0.2, d * 0.46]], 14), rng.pick([ORANGE, STEEL]), { at: p });
      else {
        b.add(block(bw, bh, d * 0.92, k * 0.06), rng.pick([RUST, RUST, ORANGE, BROWN, STEEL]), { at: p });
        b.add(block(bw * 1.03, bh * 0.26, d * 0.8, k * 0.02), rng.pick([WINDOWS, VENT, HAZARD]), { at: p });
      }
      b.add(block(bw * 0.5, bh * 1.12, d * 0.12, k * 0.02), YELLOW, { at: at(sx * w * 0.6, sy * h * 0.62, z + d * 0.08) });
    }
    z += d;
  }
  const stern = new Body([rectRing(w * 1.3, h * 1.3, k * 0.2, L * 0.26), rectRing(w * 1.8, h * 1.7, k * 0.3, L * 0.31), rectRing(w * 1.7, h * 1.6, k * 0.3, L * 0.43)]);
  b.add(stern.solid(), RUST, { crease: 20 });
  for (const [u0, u1, p] of [[6.4, 8.6, ORANGE], [3.1, 3.9, VENT], [9.1, 9.9, VENT], [0.4, 2.6, BROWN]] as const) b.add(stern.shell(0.9, 1.9, u0, u1, k * 0.06, k * 0.04), p, { crease: 20 });
  if (s.bridge) {
    // Off to one side, where there was room
    const { z: bz, width, height, length } = s.bridge;
    const x = w * 0.32;
    const base = h * 0.8;
    b.add(block(width, height * 0.55, length, k * 0.06), ORANGE, { at: at(x, base + height * 0.27, bz) });
    b.add(block(width * 1.04, height * 0.12, length * 0.96, k * 0.02), WINDOWS, { at: at(x, base + height * 0.36, bz) });
    b.add(block(width * 0.8, height * 0.34, length * 0.6, k * 0.05), RUST, { at: at(x, base + height * 0.7, bz - length * 0.1) });
    b.add(block(width * 0.72, height * 0.12, length * 0.05, k * 0.01), paint('glass'), { at: at(x, base + height * 0.74, bz - length * 0.41) });
    for (let i = 0; i < 5; i++) b.add(rod(v(x + rng.range(-0.4, 0.4) * width, base + height * 0.8, bz + rng.range(-0.3, 0.4) * length), v(x + rng.range(-0.5, 0.5) * width, base + height * rng.range(1.2, 1.9), bz + rng.range(-0.3, 0.5) * length), k * 0.025, 5, k * 0.01), STEEL);
    b.add(lathe([[height * 0.4, height * 0.16], [height * 0.3, height * 0.04], [0.02, 0]], 12, false), YELLOW, { at: place(x - width * 0.2, base + height * 1.05, bz + length * 0.3, { x: -1.1 }) });
  }
  for (const g of s.wings) {
    const [x, y, gz] = g.at;
    cageWing(b, x, y, gz, g, rng);
  }
  for (const p of s.pods) {
    const [x, y, pz] = p.at;
    const q = p.radius;
    b.add(lathe([[q * 0.4, -p.length / 2], [q, -p.length * 0.42], [q, p.length * 0.42], [q * 0.5, p.length / 2]], 14), rng.pick([ORANGE, STEEL]), { at: at(x, y, pz) });
    for (const t of [-0.3, 0, 0.3]) b.add(lathe([[q * 1.02, -q * 0.12], [q * 1.1, 0], [q * 1.02, q * 0.12]], 14), YELLOW, { at: at(x, y, pz + p.length * t) });
    if (paired(p)) b.add(block(q * 2, q * 1.8, p.length * 0.9, q * 0.2), BROWN, { at: at(-x, y, pz) });
    if (x !== 0) for (const t of [-0.25, 0.25]) b.add(rod(v(0, y * 0.3, pz + p.length * t), v(x, y, pz + p.length * t), q * 0.2, 6), STEEL, { mirror: paired(p) });
  }
  if (s.hangar) {
    const [x, y, hz] = s.hangar.at;
    const [hw, hh, hd] = s.hangar.size;
    b.add(block(hw * 1.1, hh * 1.3, hd, k * 0.06), HAZARD, { at: at(x, y, hz), mirror: x !== 0 });
    b.add(block(hw * 1.12, hh, hd * 0.9, k * 0.03), SOOT, { at: at(x, y, hz), mirror: x !== 0 });
    b.add(block(hw * 1.14, hh * 0.1, hd * 0.84, 0.2), paint('glow'), { at: at(x, y + hh * 0.34, hz), mirror: x !== 0 });
  }
  s.engines.forEach(({ at: [x, y, ez], radius: q }) => cone(b, x, y, ez, q, SOOT, STEEL, x !== 0, 12));
  return capitalModel(b, s);
}

/** Salvaged solar vanes and radiator panels on booms. */
function cageWing(b: MeshBuilder, x: number, y: number, z: number, g: CapitalShape['wings'][number], rng: Random): void {
  for (const side of paired(g) ? [1, -1] : [1]) {
    const reach = g.span * (side > 0 ? 1 : 0.7);
    const end = v((x + reach) * side, y + g.rise, z + g.sweep);
    b.add(rod(v(x * side, y, z), end, g.thick * 0.35, 8, g.thick * 0.2), STEEL);
    for (let i = 0; i < 4; i++) {
      if (rng.next() < 0.15) continue;
      const p = v(x * side, y, z).lerp(end, 0.25 + i * 0.22);
      b.add(block(reach * 0.19, g.thick * 0.25, g.chord, g.thick * 0.06), i % 2 ? BROWN : ORANGE, { at: at(p.x, p.y, p.z).multiply(rotX(0.15)) });
      b.add(block(reach * 0.17, g.thick * 0.3, g.chord * 0.9, g.thick * 0.03), VENT, { at: at(p.x, p.y, p.z).multiply(rotX(0.15)) });
    }
  }
}
