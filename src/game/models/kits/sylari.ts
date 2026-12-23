import type { CapitalShape, FighterShape } from '@/data/shapes';
import { at, block, Body, lathe, loft, MeshBuilder, rod, type Ring } from '../MeshBuilder';
import type { ShipModel } from '../ShipModel';
import { paint } from '../surface';
import { capitalModel, cone, fighterModel, leaf, paired, rotX, v } from './common';

/* Sylari: grown rather than built. Unbroken curves, silver over emerald, light running in veins. */

const SILVER = paint('primary');
const EMERALD = paint('secondary', 'veins');
const TEAL = paint('trim', 'veins');
const PEARL = paint('metal');
const GLOW = paint('glow');
const N = 16;

/** Smooth ring; `flat` squashes the underside so hulls have a belly. */
const oval = (rx: number, ry: number, z: number, y = 0, flat = 0.8): Ring =>
  Array.from({ length: N }, (_, i) => {
    const a = Math.PI / 2 - (i / N) * Math.PI * 2;
    return v(Math.cos(a) * rx, y + Math.sin(a) * ry * (Math.sin(a) < 0 ? flat : 1), z);
  });

/** A long seed: slim, swelling, then drawn out to a stem. */
function seed(L: number, w: number, h: number, waist: number, nose: number): Body {
  const rings: Ring[] = [];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const k = t < waist ? nose + (1 - nose) * Math.sin((t / waist) * Math.PI * 0.5) ** 0.9 : Math.cos(((t - waist) / (1 - waist)) * Math.PI * 0.5) ** 0.8 * 0.72 + 0.28;
    const tip = Math.min(1, t * 14 + 0.05);
    rings.push(oval(w * k * tip, h * k * tip, -L / 2 + L * 0.95 * t, h * 0.12 * Math.sin(t * Math.PI) - h * 0.1));
  }
  return new Body(rings);
}

function skin(b: MeshBuilder, body: Body, k: number, last: number): void {
  b.add(body.solid(), SILVER, { crease: 40 });
  const shell = (s0: number, s1: number, u0: number, u1: number, p: ReturnType<typeof paint>, lift = 0.05) => {
    b.add(body.shell(s0, s1, u0, u1, k * lift, k * 0.05), p, { crease: 40 });
    b.add(body.shell(s0, s1, N - u1, N - u0, k * lift, k * 0.05), p, { crease: 40 });
  };
  // Petals folded along the back, with light in the seams
  shell(last * 0.3, last * 0.92, 0.5, 2.6, EMERALD, 0.07);
  shell(last * 0.12, last * 0.62, 2.9, 4.4, EMERALD, 0.05);
  shell(last * 0.34, last * 0.94, 4.7, 6.8, TEAL, 0.04);
  shell(last * 0.2, last * 0.9, 2.68, 2.82, GLOW, 0.025);
  shell(last * 0.36, last * 0.8, 4.48, 4.62, GLOW, 0.025);
}

function petal(b: MeshBuilder, g: FighterShape['wings'][number], p: ReturnType<typeof paint>): void {
  const [x, y, z] = g.at;
  const rings = [0, 0.18, 0.38, 0.6, 0.8, 0.94, 1].map((t) => {
    const chord = g.chord * (1 + (g.tip - 1) * t) * (0.86 + 0.32 * Math.sin(t * Math.PI));
    return leaf(x + g.span * t, y + g.rise * Math.sin(t * Math.PI * 0.5), z + g.sweep * t * t, Math.max(0.05, chord), g.thick * (1 - 0.85 * t));
  });
  const wing = new Body(rings);
  b.add(wing.solid(), p, { mirror: paired(g), crease: 45 });
  b.add(wing.shell(0.5, 4.6, 1.4, 3.6, g.thick * 0.06 + 0.01, 0.03), EMERALD, { mirror: paired(g), crease: 45 });
  b.add(wing.shell(0.4, 5.4, 0.15, 0.7, g.thick * 0.04 + 0.01, 0.02), GLOW, { mirror: paired(g), crease: 45 });
}

export function sylariFighter(s: FighterShape): ShipModel {
  const b = new MeshBuilder();
  const { length: L, beam: w, height: h } = s;
  const body = seed(L, w, h, s.waist, s.nose);
  skin(b, body, Math.min(w, h), 12);
  const c = s.canopy;
  const drop = new Body([-0.5, -0.34, -0.1, 0.15, 0.36, 0.5].map((t) => {
    const k = Math.sqrt(Math.max(0.004, 1 - (t * 2) ** 2));
    return oval(c.width * k, c.height * k, c.z + c.length * t, c.y, 0.4);
  }));
  b.add(drop.solid(), paint('glass'), { crease: 50 });
  for (const g of s.wings) petal(b, g, SILVER);
  for (const f of s.fins) {
    const [x, y, z] = f.at;
    const rings = [0, 0.4, 0.8, 1].map((t) => leaf(0, 0, z + f.sweep * t * t, f.chord * (1 - 0.88 * t), 0.2 * (1 - 0.8 * t)).map((p) => v(x + p.y + f.lean * t, y + f.height * t, p.z)));
    b.add(loft(rings), EMERALD, { mirror: paired(f), crease: 45 });
  }
  for (const p of s.pods) {
    const [x, y, z] = p.at;
    const pod = new Body([-0.5, -0.38, -0.1, 0.2, 0.42, 0.5].map((t) => {
      const k = Math.sqrt(Math.max(0.01, 1 - (t * 1.96) ** 2));
      return oval(p.radius * k, p.radius * k, z + p.length * t, y, 1).map((q) => q.setX(q.x + x));
    }));
    b.add(pod.solid(), PEARL, { mirror: paired(p), crease: 45 });
    b.add(pod.shell(1, 4, 0.5, 7.5, p.radius * 0.08, 0.03), EMERALD, { mirror: paired(p), crease: 45 });
  }
  if (s.dome) {
    const [x, y, z] = s.dome.at;
    const r = s.dome.radius;
    // A flower that listens
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.add(rod(v(x, y, z), v(x + Math.cos(a) * r, y + r * 0.6, z + Math.sin(a) * r), r * 0.12, 8, r * 0.03), PEARL, { crease: 40 });
    }
    b.add(lathe([[0.02, r * 0.5], [r * 0.3, r * 0.34], [r * 0.34, 0.1], [0.02, 0]], 16), GLOW, { at: at(x, y, z).multiply(rotX(-Math.PI / 2)), crease: 50 });
  }
  for (const { at: [x, y, z], radius: r } of s.engines) {
    b.add(lathe([[r * 0.3, -r * 5], [r * 1.05, -r * 2.6], [r * 1.25, -r * 0.9], [r * 1.05, r * 0.3]], 18, false), PEARL, { at: at(x, y, z), mirror: x !== 0, crease: 45 });
    cone(b, x, y, z, r, PEARL, GLOW, x !== 0, 18);
  }
  for (const g of s.guns) {
    const [x, y, z] = g.at;
    b.add(rod(v(x, y, z + g.length), v(x, y, z), g.radius * 1.5, 10, g.radius * 0.5), PEARL, { mirror: x !== 0, crease: 40 });
    b.add(rod(v(x, y, z + g.length * 0.3), v(x, y, z + g.length * 0.2), g.radius * 1.4, 10), GLOW, { mirror: x !== 0 });
  }
  for (const r of s.rails) {
    const [x, y, z] = r.at;
    b.add(new Body([-1.2, -0.8, 0, 0.9, 1.3].map((t, i) => oval([0.03, 0.12, 0.15, 0.12, 0.05][i]! * r.size, [0.03, 0.12, 0.15, 0.12, 0.05][i]! * r.size, z + t * r.size, y, 1).map((q) => q.setX(q.x + x)))).solid(), TEAL, { mirror: x !== 0, crease: 45 });
    b.add(block(0.06 * r.size, 0.3 * r.size, 0.7 * r.size, 0.02), PEARL, { at: at(x, y + 0.2 * r.size, z), mirror: x !== 0 });
  }
  return fighterModel(b, s);
}

export function sylariCapital(s: CapitalShape): ShipModel {
  const b = new MeshBuilder();
  const { length: L, beam: w, height: h } = s;
  const k = Math.min(w, h);
  const body = seed(L, w, h, s.waist, s.nose);
  skin(b, body, k, 12);
  // Portholes scattered along the flank like phosphorescence
  for (let i = 0; i < 40; i++) {
    const t = 1.6 + (i / 40) * 8.6;
    for (const u of [3.4 + Math.sin(i * 1.7) * 0.5, 4.1 + Math.cos(i * 2.3) * 0.3]) {
      const p = body.point(t, u);
      const q = body.normal(t, u);
      b.add(rod(p.clone().addScaledVector(q, -k * 0.02), p.clone().addScaledVector(q, k * 0.075), k * 0.018, 6), GLOW, { mirror: true });
    }
  }
  // Ribs of pearl sweeping back round the hull
  for (const t of [3, 5, 7, 9]) b.add(body.shell(t, t + 0.18, 0.1, 6.9, k * 0.09, k * 0.02), PEARL, { crease: 45, mirror: true });
  for (const g of s.wings) petal(b, g, SILVER);
  if (s.bridge) {
    const { z, width, height, length } = s.bridge;
    const crest = new Body([-0.5, -0.36, -0.1, 0.2, 0.42, 0.5].map((t) => {
      const q = Math.sqrt(Math.max(0.01, 1 - (t * 1.96) ** 2));
      return oval(width * 0.5 * q, height * q, z + length * t, h * 0.82 + height * 0.1 * q, 0.5);
    }));
    b.add(crest.solid(), SILVER, { crease: 45 });
    b.add(crest.shell(0.9, 2.0, -3.2, 3.2, k * 0.03, k * 0.02), paint('glass'), { crease: 45 });
    b.add(crest.shell(2.2, 4.2, -3.4, 3.4, k * 0.04, k * 0.03), EMERALD, { crease: 45 });
    b.add(loft([0, 0.4, 0.8, 1].map((t) => leaf(0, 0, z + length * (0.05 + 0.7 * t * t), length * 0.5 * (1 - 0.9 * t), k * 0.1 * (1 - 0.8 * t)).map((p) => v(p.y, h * 0.8 + height * (0.7 + 1.5 * t), p.z)))), EMERALD, { crease: 45 });
  }
  for (const p of s.pods) {
    const [x, y, z] = p.at;
    const pod = new Body([-0.5, -0.38, -0.1, 0.2, 0.42, 0.5].map((t) => {
      const q = Math.sqrt(Math.max(0.01, 1 - (t * 1.96) ** 2));
      return oval(p.radius * q, p.radius * q, z + p.length * t, y, 1).map((r) => r.setX(r.x + x));
    }));
    b.add(pod.solid(), SILVER, { mirror: paired(p), crease: 45 });
    b.add(pod.shell(0.8, 4, 0.4, 7.6, p.radius * 0.07, p.radius * 0.05), EMERALD, { mirror: paired(p), crease: 45 });
    b.add(pod.shell(0.8, 4.2, 7.75, 8.25, p.radius * 0.05, p.radius * 0.02), GLOW, { mirror: paired(p), crease: 45 });
    if (x !== 0) b.add(rod(v(0, y * 0.4, z), v(x, y, z), p.radius * 0.5, 12, p.radius * 0.35), PEARL, { mirror: paired(p), crease: 45 });
  }
  if (s.hangar) {
    const [x, y, z] = s.hangar.at;
    const [hw, hh, hd] = s.hangar.size;
    for (const [q, p] of [[1.12, PEARL], [1, TEAL], [0.8, GLOW]] as const) {
      const ring = (d: number) => oval(hw * q * d, hh * 0.5 * q * d, z, y, 1);
      b.add(new Body([ring(0.9).map((r) => v(x + r.x * 0.2, r.y, z + (r.x / hw) * hd * 0.5 * q)), ring(1).map((r) => v(x + hw * (0.5 + (1 - q) * 0.7), r.y, z + (r.x / hw) * hd * 0.5 * q))]).solid(), p, { mirror: x !== 0, crease: 45 });
    }
  }
  for (const { at: [x, y, z], radius: r } of s.engines) {
    b.add(lathe([[r * 0.3, -r * 5], [r * 1.05, -r * 2.6], [r * 1.25, -r * 0.9], [r * 1.05, r * 0.3]], 20, false), PEARL, { at: at(x, y, z), mirror: x !== 0, crease: 45 });
    cone(b, x, y, z, r, PEARL, GLOW, x !== 0, 20);
  }
  return capitalModel(b, s);
}
