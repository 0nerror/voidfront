import type { CapitalShape, FighterShape } from '@/data/shapes';
import { Random } from '../../core/random';
import { at, block, Body, lathe, loft, MeshBuilder, place, rectRing, rod } from '../MeshBuilder';
import type { ShipModel } from '../ShipModel';
import { paint } from '../surface';
import { barrel, blade, capitalModel, cone, fighterModel, paired, plates, rail, rotX, v } from './common';

/* Commonwealth: hard edges, modules bolted to a visible frame, white and blue over black machinery. */

const WHITE = paint('primary', 'panels');
const BLUE = paint('secondary', 'panels');
const DARK = paint('trim', 'panels');
const VENT = paint('trim', 'louvers');
const METAL = paint('metal', 'panels');
const AMBER = paint('accent');
const HAZARD = paint('accent', 'hazard');
const WINDOWS = paint('trim', 'windows');

export function terranFighter(s: FighterShape): ShipModel {
  const b = new MeshBuilder();
  const { length: L, beam: w, height: h } = s;
  const nose = -L * 0.52;
  const st = (t: number, wide: number, top: number, bot: number, y = 0) => ({
    z: nose + L * 0.93 * t,
    half: [[0, y + h * top], [w * wide * 0.55, y + h * top], [w * wide, y + h * top * 0.42], [w * wide, y - h * bot * 0.4], [w * wide * 0.6, y - h * bot], [0, y - h * bot]] as Array<[number, number]>,
  });
  const body = Body.fromHalfProfiles([
    st(0, s.nose * 0.6, 0.16, 0.16, -h * 0.25), st(0.08, s.nose, 0.34, 0.3, -h * 0.22), st(s.waist * 0.45, 0.62, 0.62, 0.66, -h * 0.08),
    st(s.waist * 0.8, 0.86, 0.95, 0.85), st(s.waist, 1, 1, 0.9), st(0.88, 0.94, 0.86, 0.8), st(1, 0.72, 0.6, 0.56),
  ]);
  b.add(body.solid(), WHITE, { crease: 20 });
  const lay = plates(b, body, 10);
  const e = 0.04 * w;
  lay(0.15, 1.7, 0.15, 1.9, e, 0.04, BLUE);
  lay(2.05, 2.9, 1.1, 2.9, e, 0.04, BLUE);
  lay(3.1, 4.5, 0.15, 1.85, e * 1.6, 0.05, WHITE);
  lay(3.2, 4.4, 2.1, 2.9, e, 0.04, DARK);
  lay(4.6, 5.7, 0.2, 1.8, e, 0.04, BLUE);
  lay(1.2, 4.8, 3.2, 4.7, e, 0.05, DARK);
  lay(2.94, 3.06, 0.05, 2.95, e * 2, 0.02, AMBER);
  // Shoulder intakes: black mouths ahead of the engines
  b.add(loft([rectRing(w * 0.5, h * 0.8, 0.1, nose + L * 0.42, w * 1.05, h * 0.1), rectRing(w * 0.62, h * 0.95, 0.14, nose + L * 0.6, w * 1.08, h * 0.05), rectRing(w * 0.5, h * 0.7, 0.12, nose + L * 0.86, w, 0)]), WHITE, { mirror: true, crease: 20 });
  b.add(block(w * 0.4, h * 0.6, 0.12, 0.05), VENT, { at: at(w * 1.05, h * 0.1, nose + L * 0.415), mirror: true });

  const c = s.canopy;
  const glass = Body.fromHalfProfiles([[-0.55, 0.08, 0.25], [-0.2, 0.85, 0.85], [0.2, 1, 1], [0.6, 0.45, 0.6]].map(([t, hh, ww]) => ({
    z: c.z + c.length * t!,
    half: [[0, c.y + c.height * hh!], [c.width * ww! * 0.55, c.y + c.height * hh! * 0.85], [c.width * ww!, c.y], [0, c.y - 0.12]] as Array<[number, number]>,
  })));
  b.add(glass.solid(), paint('glass'), { crease: 12 });
  for (const t of [0.95, 2.05]) b.add(glass.shell(t, t + 0.1, -1.95, 1.95, 0.03, 0.01), paint('trim'), { crease: 20 });
  b.add(block(c.width * 1.5, c.height * 0.8, c.length * 0.8, 0.1, 0.7), WHITE, { at: at(0, c.y + c.height * 0.1, c.z + c.length * 0.95) });

  for (const g of s.wings) {
    const [x, y, z] = g.at;
    const mirror = paired(g);
    const wing = new Body([0, 0.45, 0.8, 1].map((t) => blade(x + g.span * t, y + g.rise * t, z + g.sweep * t, g.chord * (1 + (g.tip - 1) * t), g.thick * (1 - 0.55 * t))));
    b.add(wing.solid(), WHITE, { mirror, crease: 18 });
    const on = (s0: number, s1: number, u0: number, u1: number, p = BLUE) => b.add(wing.shell(s0, s1, u0, u1, 0.03 + g.thick * 0.05, 0.03), p, { mirror, crease: 18 });
    on(0.25, 1.4, 1.1, 1.9);
    on(1.55, 2.4, 1.1, 1.9, WHITE);
    on(2.45, 2.9, 0.1, 2.9, HAZARD);
    on(0.2, 2.8, 2.15, 2.85, METAL);
    on(0.3, 2.3, 4.1, 4.9, DARK);
    // Tip pod with a running light
    const tx = x + g.span;
    b.add(loft([rectRing(0.16, 0.16, 0.05, z + g.sweep - 0.7, tx, y + g.rise), rectRing(0.34, 0.34, 0.1, z + g.sweep, tx, y + g.rise), rectRing(0.3, 0.3, 0.08, z + g.sweep + g.chord * g.tip + 0.3, tx, y + g.rise)]), DARK, { mirror, crease: 20 });
    b.add(block(0.1, 0.1, 0.4, 0.02), paint('glow'), { at: at(tx + 0.17, y + g.rise, z + g.sweep + 0.3), mirror });
  }
  for (const f of s.fins) {
    const [x, y, z] = f.at;
    const up = Math.sign(f.height);
    const fin = loft([0, 1].map((t) => blade(0, 0, z + f.sweep * t, f.chord * (1 - 0.5 * t), 0.2 * (1 - 0.6 * t)).map((p) => v(x + p.y + f.lean * t, y + f.height * t, p.z))));
    b.add(fin, f.single || x === 0 ? WHITE : BLUE, { mirror: paired(f), crease: 16 });
    b.add(block(0.1, 0.24, f.chord * 0.55, 0.03), AMBER, { at: at(x + f.lean, y + f.height + up * 0.05, z + f.sweep + f.chord * 0.25), mirror: paired(f) });
  }
  for (const p of s.pods) {
    const [x, y, z] = p.at;
    const r = p.radius;
    const pod = new Body([rectRing(r, r, r * 0.3, z - p.length / 2, x, y), rectRing(r * 2, r * 2, r * 0.6, z - p.length * 0.3, x, y), rectRing(r * 2, r * 2, r * 0.6, z + p.length * 0.3, x, y), rectRing(r * 1.4, r * 1.4, r * 0.4, z + p.length / 2, x, y)]);
    b.add(pod.solid(), WHITE, { mirror: paired(p), crease: 20 });
    b.add(pod.shell(1.1, 1.9, 5.7, 9.3, 0.05 * r + 0.02, 0.04), BLUE, { mirror: paired(p) });
    b.add(pod.shell(0.95, 1.05, 0, 11.99, 0.06 * r, 0.02), HAZARD, { mirror: paired(p) });
  }
  if (s.dome) {
    const [x, y, z] = s.dome.at;
    const r = s.dome.radius;
    b.add(lathe([[0.02, r * 0.2], [r * 0.7, r * 0.16], [r, 0], [r * 0.7, -r * 0.12], [0.02, -r * 0.14]], 20), WHITE, { at: at(x, y, z).multiply(rotX(-Math.PI / 2)), crease: 30 });
    b.add(lathe([[r * 1.02, r * 0.05], [r * 1.05, 0], [r * 1.02, -r * 0.05]], 20), paint('glow'), { at: at(x, y, z).multiply(rotX(-Math.PI / 2)) });
    b.add(rod(v(x, y, z), v(x, y - r * 0.7, z + 0.3), r * 0.16, 8), DARK);
  }
  for (const { at: [x, y, z], radius: r } of s.engines) {
    b.add(loft([rectRing(r * 1.9, r * 1.9, r * 0.5, z - r * 4.2, x, y), rectRing(r * 2.5, r * 2.5, r * 0.7, z - r * 2.8, x, y), rectRing(r * 2.4, r * 2.4, r * 0.7, z - r * 0.7, x, y)]), WHITE, { mirror: x !== 0, crease: 20 });
    b.add(block(r * 2.7, r * 0.8, r * 1.5, 0.05), VENT, { at: at(x, y, z - r * 1.8), mirror: x !== 0 });
    b.add(block(r * 1.5, r * 0.2, r * 2.2, 0.04), BLUE, { at: at(x, y + r * 1.28, z - r * 2), mirror: x !== 0 });
    cone(b, x, y, z, r, paint('metal'), AMBER, x !== 0);
  }
  for (const g of s.guns) barrel(b, ...g.at, g.length, g.radius, paint('metal'), BLUE, g.at[0] !== 0);
  for (const r of s.rails) rail(b, ...r.at, r.size, AMBER, paint('primary'), r.at[0] !== 0);
  return fighterModel(b, s);
}

export function terranCapital(s: CapitalShape): ShipModel {
  const b = new MeshBuilder();
  const rng = new Random(s.seed);
  const { length: L, beam: w, height: h } = s;
  const ring = (t: number, ww: number, hh: number, y = 0) => rectRing(w * 2 * ww, h * 2 * hh, Math.min(w, h) * 0.45 * Math.min(ww, hh), -L / 2 + L * t, 0, y);
  // Armoured bow, exposed waist, engine block: three modules on a spine
  const bow = new Body([ring(0, s.nose, 0.3, -h * 0.2), ring(0.06, s.nose * 1.3, 0.5, -h * 0.15), ring(0.2, 0.75, 0.85), ring(0.36, 0.92, 1)]);
  b.add(bow.solid(), WHITE, { crease: 20 });
  const mid = new Body([ring(0.34, 0.5, 0.62), ring(0.66, 0.5, 0.62)]);
  b.add(mid.solid(), DARK, { crease: 20 });
  const aft = new Body([ring(0.6, 0.8, 0.86), ring(0.66, 1, 1), ring(0.86, 1, 0.96), ring(0.94, 0.86, 0.8)]);
  b.add(aft.solid(), WHITE, { crease: 20 });
  const k = Math.min(w, h);
  const armour = (body: Body, s0: number, s1: number, u0: number, u1: number, lift: number, p = BLUE) => b.add(body.shell(s0, s1, u0, u1, k * lift, k * 0.05), p, { crease: 20 });
  armour(bow, 1.15, 2.85, 6.4, 8.6, 0.07);
  armour(bow, 0.2, 1.05, 6.2, 8.8, 0.05, WHITE);
  for (const [u0, u1] of [[1.1, 1.9], [4.1, 4.9], [10.1, 10.9]] as const) armour(bow, 1.2, 2.9, u0, u1, 0.05, WHITE);
  armour(bow, 2.4, 2.55, 0, 11.99, 0.1, HAZARD);
  armour(aft, 1.1, 1.9, 6.3, 8.7, 0.08);
  armour(aft, 1.05, 1.95, 0.2, 2.8, 0.05, DARK);
  for (const u of [3.5, 9.5]) {
    armour(aft, 1.05, 1.95, u - 0.42, u + 0.42, 0.06, WINDOWS);
    armour(bow, 1.6, 2.9, u - 0.4, u + 0.4, 0.05, WINDOWS);
  }
  // Waist: cargo and fuel modules between frames
  const cells = Math.max(3, Math.round(L / (k * 2.6)));
  for (let i = 0; i < cells; i++) {
    const z = -L * 0.15 + (L * 0.28 * (i + 0.5)) / cells;
    const d = (L * 0.28) / cells;
    b.add(block(w * 1.7, h * 1.75, d * 0.12, k * 0.2), METAL, { at: at(0, 0, z - d / 2) });
    b.add(block(w * 0.42, h * 0.9, d * 0.7, k * 0.12), i % 2 ? WHITE : BLUE, { at: at(w * 0.62, h * 0.12, z), mirror: true });
    b.add(block(w * 0.8, h * 0.3, d * 0.66, k * 0.08), i % 2 ? DARK : HAZARD, { at: at(0, h * 0.72, z) });
    b.add(rod(v(w * 0.3, -h * 0.78, z - d / 2), v(w * 0.3, -h * 0.78, z + d / 2), k * 0.13, 8), METAL, { mirror: true });
  }
  if (s.bridge) {
    const { z, width, height, length } = s.bridge;
    const base = h * 0.94;
    const tower = (ww: number, hh: number, d: number, y: number, dz: number, p = WHITE, taper = 0.84) =>
      b.add(loft([rectRing(ww, d, Math.min(ww, d) * 0.16, 0), rectRing(ww * taper, d * taper, Math.min(ww, d) * 0.14, hh)]), p, { at: at(0, y, z + dz).multiply(rotX(-Math.PI / 2)), crease: 20 });
    tower(width * 1.4, height * 0.36, length * 1.3, base, 0);
    tower(width, height * 0.4, length, base + height * 0.34, length * 0.06, BLUE);
    tower(width * 0.94, height * 0.1, length * 0.94, base + height * 0.52, length * 0.06, WINDOWS, 1);
    tower(width * 1.25, height * 0.16, length * 0.55, base + height * 0.72, -length * 0.06, WHITE, 0.9);
    b.add(block(width * 1.15, height * 0.07, length * 0.05, 0.2), paint('glass'), { at: at(0, base + height * 0.8, z - length * 0.34) });
    for (const [x, hh] of [[0, 0.75], [width * 0.36, 0.5]] as const) {
      b.add(rod(v(x, base + height * 0.86, z + length * 0.1), v(x, base + height * (0.86 + hh), z + length * 0.2), k * 0.035, 6, k * 0.012), paint('metal'), { mirror: x !== 0 });
    }
    b.add(lathe([[height * 0.24, 0], [height * 0.2, height * 0.05], [0.02, height * 0.08]], 14), METAL, { at: place(0, base + height * 0.98, z + length * 0.32, { x: -0.5 }) });
  }
  for (const g of s.wings) {
    const [x, y, z] = g.at;
    const wing = new Body([0, 0.55, 1].map((t) => blade(x + g.span * t, y + g.rise * t, z + g.sweep * t, g.chord * (1 + (g.tip - 1) * t), g.thick * (1 - 0.4 * t))));
    b.add(wing.solid(), WHITE, { mirror: paired(g), crease: 18 });
    b.add(wing.shell(0.2, 1.8, 1.1, 1.9, g.thick * 0.12, g.thick * 0.1), BLUE, { mirror: paired(g), crease: 18 });
    b.add(wing.shell(0.2, 1.8, 4.1, 4.9, g.thick * 0.1, g.thick * 0.1), VENT, { mirror: paired(g), crease: 18 });
  }
  for (const p of s.pods) {
    const [x, y, z] = p.at;
    const r = p.radius;
    const pod = new Body([rectRing(r * 1.2, r * 1.2, r * 0.4, z - p.length / 2, x, y), rectRing(r * 2, r * 2, r * 0.55, z - p.length * 0.34, x, y), rectRing(r * 2, r * 2, r * 0.55, z + p.length * 0.4, x, y), rectRing(r * 1.6, r * 1.6, r * 0.5, z + p.length / 2, x, y)]);
    b.add(pod.solid(), WHITE, { mirror: paired(p), crease: 20 });
    b.add(pod.shell(1.06, 1.94, 6.2, 8.8, r * 0.1, r * 0.06), BLUE, { mirror: paired(p) });
    b.add(pod.shell(1.06, 1.94, 3.1, 3.9, r * 0.07, r * 0.04), WINDOWS, { mirror: paired(p) });
    b.add(pod.shell(1.06, 1.94, 9.1, 9.9, r * 0.07, r * 0.04), VENT, { mirror: paired(p) });
    if (x !== 0) b.add(loft([rectRing(p.length * 0.3, r * 0.7, r * 0.1, 0), rectRing(p.length * 0.24, r * 0.6, r * 0.1, x)]), DARK, { at: place(0, y, z, { y: Math.PI / 2 }), mirror: paired(p), crease: 20 });
  }
  if (s.hangar) hangar(b, s.hangar, AMBER);
  for (const { at: [x, y, z], radius: r } of s.engines) cone(b, x, y, z, r, paint('trim', 'louvers'), AMBER, x !== 0, 18);
  for (let i = 0; i < 46; i++) {
    const p = aft.point(rng.range(0.9, 2.2), rng.pick([2.95, 4.05, 9.0, 10, 6.1, 8.9]) + rng.range(-0.06, 0.06));
    b.add(block(k * rng.range(0.08, 0.2), k * rng.range(0.06, 0.16), k * rng.range(0.15, 0.5), k * 0.02), rng.pick([METAL, DARK]), { at: at(p.x, p.y, p.z) });
  }
  return capitalModel(b, s);
}

export function hangar(b: MeshBuilder, h: NonNullable<CapitalShape['hangar']>, rim: ReturnType<typeof paint>): void {
  const [x, y, z] = h.at;
  const [w, t, d] = h.size;
  const mirror = x !== 0;
  b.add(block(w * 1.08, t * 1.35, d, Math.min(w, t) * 0.12), rim, { at: at(x, y, z), mirror });
  b.add(block(w * 1.1, t, d * 0.9, Math.min(w, t) * 0.05), paint('trim'), { at: at(x, y, z), mirror });
  b.add(block(w * 1.12, t * 0.12, d * 0.84, 0.2), paint('glow'), { at: at(x, y + t * 0.32, z), mirror });
  b.add(block(w * 1.12, t * 0.06, d * 0.84, 0.2), paint('glow'), { at: at(x, y - t * 0.36, z), mirror });
}
