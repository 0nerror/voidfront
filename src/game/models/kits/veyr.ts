import type { CapitalShape, FighterShape } from '@/data/shapes';
import { at, block, Body, loft, MeshBuilder, place, rectRing, rod } from '../MeshBuilder';
import type { ShipModel } from '../ShipModel';
import { paint } from '../surface';
import { barrel, blade, capitalModel, cone, fighterModel, paired, plates, rail, rotX, v } from './common';
import { hangar } from './terran';

/* Dominion: black hulls under crimson carapace, gold at every joint, crowns and spines. */

const HULL = paint('primary', 'panels');
const RED = paint('secondary', 'panels');
const RED_PLAIN = paint('secondary');
const GOLD = paint('accent');
const DARK = paint('trim', 'panels');
const VENT = paint('trim', 'louvers');
const WINDOWS = paint('trim', 'windows');
const METAL = paint('metal', 'panels');

export function veyrFighter(s: FighterShape): ShipModel {
  const b = new MeshBuilder();
  const { length: L, beam: w, height: h } = s;
  const nose = -L * 0.52;
  const st = (t: number, wide: number, top: number, bot: number, y = 0) => ({
    z: nose + L * 0.92 * t,
    half: [[0, y + h * top], [w * wide * 0.5, y + h * top * 0.86], [w * wide * 0.92, y + h * top * 0.3], [w * wide, y], [w * wide * 0.8, y - h * bot * 0.55], [w * wide * 0.34, y - h * bot], [0, y - h * bot * 1.04]] as Array<[number, number]>,
  });
  const body = Body.fromHalfProfiles([
    st(0, 0.05, 0.05, 0.05, -h * 0.3), st(0.12, s.nose + 0.12, 0.3, 0.25, -h * 0.22), st(s.waist * 0.45, 0.55, 0.6, 0.5, -h * 0.1),
    st(s.waist * 0.75, 0.86, 0.92, 0.75), st(s.waist, 1, 1, 0.8), st(0.86, 0.94, 0.82, 0.72), st(1, 0.74, 0.58, 0.55),
  ]);
  b.add(body.solid(), HULL, { crease: 24 });
  const lay = plates(b, body, 12);
  const e = h * 0.07;
  lay(0.1, 0.95, 0.1, 2.8, e * 0.5, 0.03, GOLD);
  lay(1.05, 1.9, 0.85, 2.85, e * 0.7, 0.04, RED);
  for (let i = 0; i < 4; i++) lay(2.45 + i * 0.72, 3.08 + i * 0.72, 0.12, 1.75, e * (1 + 0.25 * (i % 2)), 0.05, i === 1 ? RED_PLAIN : RED);
  lay(2.2, 5.2, 3.2, 4.4, e * 0.6, 0.04, DARK);
  lay(3.0, 5.0, 1.9, 2.8, e * 0.5, 0.04, HULL);

  const c = s.canopy;
  const glass = Body.fromHalfProfiles([[-0.55, 0.12, 0.3], [-0.15, 0.85, 0.85], [0.25, 1, 1], [0.6, 0.4, 0.7]].map(([t, hh, ww]) => ({
    z: c.z + c.length * t!,
    half: [[0, c.y + c.height * hh!], [c.width * ww! * 0.6, c.y + c.height * hh! * 0.78], [c.width * ww!, c.y], [0, c.y - 0.1]] as Array<[number, number]>,
  })));
  b.add(glass.solid(), paint('glass'), { crease: 8 });
  for (const t of [0.8, 1.5, 2.2]) b.add(glass.shell(t, t + 0.12, -1.95, 1.95, 0.035, 0.012), paint('trim'), { crease: 20 });

  for (const g of s.wings) {
    const [x, y, z] = g.at;
    const mirror = paired(g);
    // Sickles: the leading edge bows out before it turns
    const bow = Math.sign(g.sweep || 1) * g.chord * 0.16;
    const wing = new Body([0, 0.3, 0.6, 0.85, 1].map((t) =>
      blade(x + g.span * t, y + g.rise * t * t, z + g.sweep * t * t - bow * Math.sin(t * Math.PI), g.chord * (1 + (g.tip - 1) * t ** 1.3), g.thick * (1 - 0.8 * t)),
    ));
    b.add(wing.solid(), HULL, { mirror, crease: 18 });
    const on = (s0: number, s1: number, u0: number, u1: number, p = RED, lift = 0.05) => b.add(wing.shell(s0, s1, u0, u1, g.thick * lift + 0.02, 0.035), p, { mirror, crease: 18 });
    on(0.2, 1.02, 1.08, 1.92, RED, 0.1);
    on(1.1, 1.98, 1.08, 1.92, RED, 0.1);
    on(2.06, 3.0, 1.08, 1.92, RED_PLAIN, 0.08);
    on(0.15, 3.85, 0.06, 0.86, GOLD, 0.03);
    on(0.3, 2.8, 2.12, 2.88, METAL);
    on(0.3, 2.6, 4.1, 4.9, DARK);
  }
  for (const f of s.fins) {
    const [x, y, z] = f.at;
    const spine = loft([[0, 1], [0.6, 0.55], [1, 0.1]].map(([t, k]) => blade(0, 0, z + f.sweep * t! * t!, f.chord * k!, 0.24 * k! + 0.02).map((p) => v(x + p.y + f.lean * t!, y + f.height * t!, p.z))));
    b.add(spine, x === 0 ? GOLD : RED_PLAIN, { mirror: paired(f), crease: 16 });
  }
  for (const p of s.pods) {
    const [x, y, z] = p.at;
    const r = p.radius;
    const pod = new Body([rectRing(r * 0.5, r * 0.6, r * 0.15, z - p.length * 0.55, x, y), rectRing(r * 1.8, r * 2, r * 0.7, z - p.length * 0.25, x, y), rectRing(r * 2, r * 2.1, r * 0.8, z + p.length * 0.25, x, y), rectRing(r * 1.3, r * 1.4, r * 0.5, z + p.length / 2, x, y)]);
    b.add(pod.solid(), HULL, { mirror: paired(p), crease: 22 });
    b.add(pod.shell(0.95, 1.5, 5.9, 9.1, r * 0.14, 0.04), RED, { mirror: paired(p) });
    b.add(pod.shell(1.56, 2.1, 5.9, 9.1, r * 0.14, 0.04), RED, { mirror: paired(p) });
    b.add(pod.shell(0.15, 0.7, 5.8, 9.2, r * 0.06, 0.02), GOLD, { mirror: paired(p) });
  }
  if (s.dome) {
    // An augur's eye: a lit slit in a gold ring
    const [x, y, z] = s.dome.at;
    const r = s.dome.radius;
    b.add(loft([rectRing(r * 2.2, r * 0.7, r * 0.3, -r * 0.6), rectRing(r * 2.6, r * 0.9, r * 0.4, 0), rectRing(r * 1.6, r * 0.6, r * 0.25, r * 1.3)]), HULL, { at: at(x, y, z), crease: 20 });
    b.add(block(r * 2.3, r * 0.22, r * 0.3, 0.04), paint('glow'), { at: at(x, y, z - r * 0.5) });
    for (const k of [-1, 0, 1]) b.add(rod(v(x + k * r * 0.8, y + r * 0.3, z), v(x + k * r * 1.3, y + r * (1.5 - Math.abs(k) * 0.4), z + r * 1.1), r * 0.09, 6, r * 0.02), GOLD);
  }
  for (const { at: [x, y, z], radius: r } of s.engines) {
    b.add(loft([rectRing(r * 1.6, r * 1.7, r * 0.5, z - r * 4.4, x, y), rectRing(r * 2.5, r * 2.4, r * 0.8, z - r * 2.4, x, y), rectRing(r * 2.2, r * 2.2, r * 0.8, z - r * 0.4, x, y)]), DARK, { mirror: x !== 0, crease: 22 });
    b.add(block(r * 2.62, r * 0.5, r * 1.7, 0.05), VENT, { at: at(x, y, z - r * 1.8), mirror: x !== 0 });
    for (let i = 0; i < 6; i++) {
      const m = place(x, y, z, { z: (i / 6) * Math.PI * 2 }).multiply(at(0, r * 1.12, r * 0.4));
      b.add(block(r * 0.3, r * 0.14, r * 1.5, 0.02, 0.7), GOLD, { at: m, mirror: x !== 0 });
    }
    cone(b, x, y, z, r, paint('metal'), paint('trim'), x !== 0);
  }
  for (const g of s.guns) barrel(b, ...g.at, g.length, g.radius, paint('metal'), GOLD, g.at[0] !== 0);
  for (const r of s.rails) rail(b, ...r.at, r.size, RED_PLAIN, paint('metal'), r.at[0] !== 0);
  return fighterModel(b, s);
}

export function veyrCapital(s: CapitalShape): ShipModel {
  const b = new MeshBuilder();
  const { length: L, beam: w, height: h } = s;
  const st = (t: number, wide: number, top: number, bot: number) => ({
    z: -L / 2 + L * t * 0.95,
    half: [[0, h * top], [w * wide * 0.5, h * top * 0.94], [w * wide * 0.88, h * top * 0.45], [w * wide, h * 0.06], [w * wide, -h * 0.1], [w * wide * 0.72, -h * bot * 0.66], [w * wide * 0.3, -h * bot], [0, -h * bot * 1.04]] as Array<[number, number]>,
  });
  const body = Body.fromHalfProfiles([
    st(0, s.nose * 0.3, 0.12, 0.2), st(0.1, s.nose, 0.36, 0.42), st(0.3, 0.72, 0.72, 0.72), st(s.waist * 0.9, 0.96, 0.95, 0.95), st(s.waist + 0.12, 1, 1, 1), st(0.9, 0.9, 0.86, 0.84), st(1, 0.72, 0.62, 0.6),
  ]);
  b.add(body.solid(), HULL, { crease: 22 });
  const lay = plates(b, body, 14);
  const k = Math.min(w, h);
  // Overlapping crimson segments with gilded ribs between, like the back of a beetle
  const n = Math.max(5, Math.round(L / (k * 1.9)));
  for (let i = 0; i < n; i++) {
    const s0 = 0.5 + (i * 5) / n;
    const s1 = 0.5 + ((i + 0.84) * 5) / n;
    lay(s0, s1, 0.3, 2.0, k * 0.1, k * 0.05, RED);
    lay(s0 + 0.04, s1 - 0.04, 2.15, 2.9, k * 0.07, k * 0.04, HULL);
    lay(s0, s1, 4.15, 5.05, k * 0.07, k * 0.04, i % 2 ? DARK : HULL);
    lay(s0, s1, 5.2, 6.6, k * 0.06, k * 0.04, RED);
    lay(s1 + 0.02, s0 + 5 / n - 0.02, 0.0, 2.95, k * 0.13, k * 0.02, GOLD);
  }
  lay(0.8, 5.6, 3.15, 3.85, k * 0.03, k * 0.02, WINDOWS);
  // Mandibles either side of the bow
  const jaw = new Body([0, 0.3, 0.65, 1].map((t) => rectRing(k * (0.08 + 0.34 * t), k * (0.12 + 0.5 * t), k * 0.06, -L * 0.6 + L * 0.34 * t, w * (0.36 + 0.42 * Math.sin(t * 1.9)), -h * 0.05)));
  b.add(jaw.solid(), HULL, { mirror: true, crease: 20 });
  b.add(jaw.shell(0.9, 2.8, 6.4, 8.6, k * 0.06, k * 0.04), RED, { mirror: true });
  b.add(jaw.shell(0.05, 0.75, 6, 10, k * 0.02, k * 0.01), GOLD, { mirror: true });

  for (const g of s.wings) {
    const [x, y, z] = g.at;
    const wing = new Body([0, 0.4, 0.75, 1].map((t) => blade(x + g.span * t, y + g.rise * t * t, z + g.sweep * t * t, g.chord * (1 + (g.tip - 1) * t), g.thick * (1 - 0.6 * t))));
    b.add(wing.solid(), HULL, { mirror: paired(g), crease: 16 });
    const on = (s0: number, s1: number, u0: number, u1: number, p = RED, lift = 0.16) => b.add(wing.shell(s0, s1, u0, u1, g.thick * lift, g.thick * 0.1), p, { mirror: paired(g), crease: 16 });
    on(0.1, 0.95, 1.06, 1.94);
    on(1.05, 1.95, 1.06, 1.94);
    on(2.05, 2.9, 1.06, 1.94, HULL);
    on(0.05, 2.95, 0.15, 0.85, GOLD, 0.06);
    on(0.1, 2.8, 2.15, 2.85, VENT, 0.05);
    on(0.1, 2.8, 4.1, 4.9, DARK, 0.1);
  }
  if (s.bridge) {
    const { z, width, height, length } = s.bridge;
    const base = h * 0.9;
    const tier = (ww: number, y: number, hh: number, d: number, p = HULL, taper = 0.84) =>
      b.add(loft([rectRing(ww, d, Math.min(ww, d) * 0.18, 0), rectRing(ww * taper, d * taper, Math.min(ww, d) * 0.15, hh)]), p, { at: at(0, base + y, z).multiply(rotX(-Math.PI / 2)), crease: 20 });
    tier(width * 1.5, 0, height * 0.3, length * 1.5);
    tier(width * 1.34, height * 0.28, height * 0.05, length * 1.32, GOLD, 0.98);
    tier(width * 1.05, height * 0.3, height * 0.34, length * 1.05, RED);
    tier(width * 0.98, height * 0.4, height * 0.1, length * 0.98, WINDOWS, 1);
    tier(width * 0.95, height * 0.62, height * 0.05, length * 0.9, GOLD, 0.98);
    tier(width * 0.8, height * 0.64, height * 0.3, length * 0.7, HULL, 0.74);
    b.add(block(width * 0.72, height * 0.06, length * 0.05, 0.2), paint('glass'), { at: at(0, base + height * 0.78, z - length * 0.32) });
    for (const [x, hh, lean] of [[0, 0.8, 0], [0.22, 0.6, 0.24], [0.42, 0.38, 0.5]] as const) {
      b.add(loft([rectRing(k * 0.05, k * 0.3, k * 0.02, 0), rectRing(k * 0.015, k * 0.05, k * 0.005, height * hh)]), GOLD, { at: place(width * x, base + height * 0.86, z + length * 0.06, { z: -lean }).multiply(rotX(-Math.PI / 2 + 0.16)), mirror: x !== 0 });
    }
  }
  for (const p of s.pods) {
    const [x, y, z] = p.at;
    const r = p.radius;
    const pod = new Body([rectRing(r * 0.7, r * 0.8, r * 0.25, z - p.length * 0.55, x, y), rectRing(r * 1.8, r * 1.9, r * 0.6, z - p.length * 0.25, x, y), rectRing(r * 2, r * 2.1, r * 0.7, z + p.length * 0.2, x, y), rectRing(r * 1.7, r * 1.8, r * 0.6, z + p.length / 2, x, y)]);
    b.add(pod.solid(), HULL, { mirror: paired(p), crease: 20 });
    b.add(pod.shell(0.4, 1.3, 6.1, 8.9, r * 0.14, r * 0.07), RED, { mirror: paired(p) });
    b.add(pod.shell(1.4, 2.8, 6.1, 8.9, r * 0.14, r * 0.07), RED, { mirror: paired(p) });
    b.add(pod.shell(1.3, 1.4, 5.6, 9.4, r * 0.2, r * 0.03), GOLD, { mirror: paired(p) });
    if (x !== 0) b.add(loft([rectRing(p.length * 0.34, r * 0.8, r * 0.2, 0), rectRing(p.length * 0.24, r * 0.6, r * 0.15, x)]), METAL, { at: place(0, y, z, { y: Math.PI / 2 }), mirror: paired(p), crease: 20 });
  }
  if (s.hangar) hangar(b, s.hangar, GOLD);
  for (const { at: [x, y, z], radius: r } of s.engines) {
    cone(b, x, y, z, r, paint('trim', 'louvers'), GOLD, x !== 0, 18);
    for (let i = 0; i < 6; i++) b.add(block(r * 0.28, r * 0.2, r * 1.7, r * 0.05, 0.7), METAL, { at: place(x, y, z, { z: (i / 6) * Math.PI * 2 }).multiply(at(0, r * 1.14, r * 0.3)), mirror: x !== 0 });
  }
  return capitalModel(b, s);
}
