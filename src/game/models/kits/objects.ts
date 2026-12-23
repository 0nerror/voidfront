import type { ObjectShape } from '@/data/shapes';
import { Random } from '../../core/random';
import { at, block, lathe, loft, MeshBuilder, place, rectRing, rod } from '../MeshBuilder';
import type { ShipModel } from '../ShipModel';
import { paint } from '../surface';
import { rotX, rotZ, v } from './common';

const MAIN = paint('primary', 'panels');
const SECOND = paint('secondary', 'panels');
const TRIM = paint('trim', 'panels');
const METAL = paint('metal', 'panels');
const WINDOWS = paint('trim', 'windows');
const HAZARD = paint('accent', 'hazard');
const ACCENT = paint('accent');
const GLOW = paint('glow');

const FORMS: Record<ObjectShape['form'], (b: MeshBuilder, s: number, rng: Random) => void> = {
  pod(b, s) {
    b.add(lathe([[s * 0.1, -s * 0.5], [s * 0.3, -s * 0.36], [s * 0.34, 0], [s * 0.34, s * 0.3], [s * 0.22, s * 0.44]], 12), MAIN, { crease: 20 });
    b.add(lathe([[s * 0.345, -s * 0.04], [s * 0.37, 0], [s * 0.37, s * 0.08], [s * 0.345, s * 0.12]], 12), HAZARD);
    b.add(block(s * 0.24, s * 0.14, s * 0.16, s * 0.03), paint('glass'), { at: at(0, s * 0.24, -s * 0.26) });
    b.add(lathe([[s * 0.05, 0], [s * 0.05, s * 0.05]], 8), GLOW, { at: at(0, s * 0.36, s * 0.16).multiply(rotX(-Math.PI / 2)) });
    for (let i = 0; i < 4; i++) b.add(block(s * 0.04, s * 0.18, s * 0.22, 0.02), TRIM, { at: rotZ((i * Math.PI) / 2 + 0.78).multiply(at(0, s * 0.36, s * 0.34)) });
  },
  crate(b, s) {
    b.add(block(s * 0.6, s * 0.6, s, s * 0.06), MAIN);
    for (const z of [-0.36, 0, 0.36]) b.add(block(s * 0.66, s * 0.66, s * 0.07, s * 0.06), TRIM, { at: at(0, 0, s * z) });
    b.add(block(s * 0.3, s * 0.63, s * 0.22, 0.02), HAZARD, { at: at(0, 0, s * 0.18) });
    b.add(block(s * 0.63, s * 0.06, s * 0.16, 0.02), GLOW, { at: at(0, s * 0.12, -s * 0.18) });
  },
  beacon(b, s) {
    b.add(lathe([[s * 0.06, -s * 0.5], [s * 0.1, -s * 0.2], [s * 0.1, s * 0.2], [s * 0.06, s * 0.5]], 8), METAL, { at: rotX(-Math.PI / 2) });
    b.add(lathe([[s * 0.02, s * 0.62], [s * 0.1, s * 0.54], [s * 0.1, s * 0.5]], 10), GLOW, { at: rotX(-Math.PI / 2) });
    for (let i = 0; i < 3; i++) {
      const m = place(0, 0, 0, { y: (i / 3) * Math.PI * 2 });
      b.add(rod(v(0, 0, 0), v(0, 0, s * 0.34), s * 0.02, 6), METAL, { at: m });
      b.add(block(s * 0.3, s * 0.015, s * 0.34, s * 0.004), SECOND, { at: m.clone().multiply(at(0, 0, s * 0.42)) });
    }
    b.add(block(s * 0.24, s * 0.12, s * 0.24, s * 0.03), MAIN);
  },
  mine(b, s) {
    b.add(lathe([[s * 0.05, -s * 0.3], [s * 0.24, -s * 0.2], [s * 0.32, 0], [s * 0.24, s * 0.2], [s * 0.05, s * 0.3]], 10), MAIN, { crease: 12 });
    b.add(lathe([[s * 0.325, -s * 0.02], [s * 0.34, 0], [s * 0.325, s * 0.02]], 10), GLOW);
    const dirs = [v(1, 0, 0), v(-1, 0, 0), v(0, 1, 0), v(0, -1, 0), v(0, 0, 1), v(0, 0, -1), v(0.6, 0.6, 0.6), v(-0.6, 0.6, -0.6), v(0.6, -0.6, -0.6), v(-0.6, -0.6, 0.6)];
    for (const d of dirs) b.add(rod(d.clone().setLength(s * 0.24), d.clone().setLength(s * 0.5), s * 0.035, 6, s * 0.012), METAL);
  },
  station(b, s, rng) {
    // Hub, spokes, ring and docking arms
    b.add(lathe([[s * 0.05, -s * 0.42], [s * 0.09, -s * 0.36], [s * 0.09, -s * 0.1], [s * 0.14, -s * 0.06], [s * 0.14, s * 0.08], [s * 0.08, s * 0.13], [s * 0.08, s * 0.3], [s * 0.03, s * 0.4]], 16), MAIN, { at: rotX(-Math.PI / 2), crease: 20 });
    b.add(lathe([[s * 0.142, -s * 0.02], [s * 0.15, 0], [s * 0.15, s * 0.04], [s * 0.142, s * 0.06]], 16), WINDOWS, { at: rotX(-Math.PI / 2) });
    const segments = 12;
    for (let i = 0; i < segments; i++) {
      const m = place(0, 0, 0, { y: (i / segments) * Math.PI * 2 });
      if (i !== 5) {
        b.add(block(s * 0.2, s * 0.07, s * 0.06, s * 0.012), i % 3 === 0 ? SECOND : MAIN, { at: m.clone().multiply(at(0, 0, s * 0.42)) });
        b.add(block(s * 0.17, s * 0.022, s * 0.066, s * 0.004), WINDOWS, { at: m.clone().multiply(at(0, s * 0.008, s * 0.42)) });
      }
      if (i % 3 === 0) b.add(block(s * 0.03, s * 0.03, s * 0.32, s * 0.006), TRIM, { at: m.clone().multiply(at(0, 0, s * 0.26)) });
      if (i % 4 === 1) {
        b.add(block(s * 0.022, s * 0.018, s * 0.16, s * 0.004), METAL, { at: m.clone().multiply(at(0, 0, s * 0.52)) });
        b.add(block(s * 0.05, s * 0.03, s * 0.03, s * 0.006), HAZARD, { at: m.clone().multiply(at(0, 0, s * 0.6)) });
      }
    }
    for (const y of [-0.3, 0.22]) b.add(block(s * 0.5, s * 0.004, s * 0.12, 0.2), SECOND, { at: at(0, s * y, 0) });
    for (let i = 0; i < 30; i++) {
      const a = rng.range(0, Math.PI * 2);
      b.add(block(s * rng.range(0.01, 0.03), s * rng.range(0.01, 0.04), s * rng.range(0.01, 0.03), 0.2), rng.pick([METAL, TRIM]), { at: at(Math.cos(a) * s * 0.1, s * rng.range(-0.34, 0.26), Math.sin(a) * s * 0.1) });
    }
  },
  relay(b, s) {
    b.add(block(s * 0.14, s * 0.14, s * 0.5, s * 0.03), MAIN);
    b.add(block(s * 0.145, s * 0.05, s * 0.4, s * 0.01), WINDOWS);
    b.add(lathe([[s * 0.34, s * 0.14], [s * 0.26, s * 0.05], [s * 0.1, 0], [0.02, 0]], 22, false), SECOND, { at: place(0, s * 0.16, -s * 0.12, { x: 0.3 }), crease: 30 });
    b.add(lathe([[0.02, -s * 0.01], [s * 0.1, -s * 0.01], [s * 0.26, s * 0.04], [s * 0.345, s * 0.14]], 22, false), METAL, { at: place(0, s * 0.16, -s * 0.12, { x: 0.3 }), crease: 30 });
    b.add(rod(v(0, s * 0.12, -s * 0.12), v(0, s * 0.24, -s * 0.36), s * 0.01, 6), ACCENT);
    b.add(block(s * 0.03, s * 0.03, s * 0.03, 0.1), GLOW, { at: at(0, s * 0.24, -s * 0.37) });
    for (const x of [1, -1]) {
      b.add(rod(v(0, 0, s * 0.12), v(x * s * 0.2, 0, s * 0.12), s * 0.012, 6), METAL);
      b.add(block(s * 0.34, s * 0.008, s * 0.24, s * 0.002), TRIM, { at: at(x * s * 0.36, 0, s * 0.12) });
    }
  },
  node(b, s) {
    // Builders' work: nested broken rings round a light nobody lit
    for (const [r, tilt, from, to] of [[0.46, 0.3, 0, 10], [0.33, 1.4, 3, 14], [0.2, 2.3, 1, 13]] as const) {
      for (let i = from; i < to; i++) {
        const m = place(0, 0, 0, { x: tilt, z: (i / 14) * Math.PI * 2 }).multiply(at(0, s * r, 0));
        b.add(block(s * r * 0.4, s * 0.055, s * 0.075, s * 0.012), i % 4 === 0 ? SECOND : MAIN, { at: m });
        b.add(block(s * r * 0.3, s * 0.012, s * 0.08, s * 0.003), i % 2 ? GLOW : ACCENT, { at: m });
      }
    }
    b.add(lathe([[0.02, -s * 0.1], [s * 0.06, -s * 0.05], [s * 0.075, 0], [s * 0.06, s * 0.05], [0.02, s * 0.1]], 8), GLOW, { crease: 5 });
    for (let i = 0; i < 4; i++) {
      const d = v(Math.cos(i * 1.57 + 0.6), Math.sin(i * 2.1), Math.sin(i * 1.57 + 0.6)).normalize();
      b.add(rod(d.clone().multiplyScalar(s * 0.09), d.clone().multiplyScalar(s * 0.2), s * 0.008, 5), ACCENT);
    }
  },
  wreck(b, s, rng) {
    // A freighter's back half, opened along the seams
    b.add(loft([rectRing(s * 0.24, s * 0.22, s * 0.05, -s * 0.1, 0, 0), rectRing(s * 0.3, s * 0.28, s * 0.07, s * 0.1), rectRing(s * 0.26, s * 0.24, s * 0.06, s * 0.42)]), MAIN, { crease: 20 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const base = v(Math.cos(a) * s * 0.11, Math.sin(a) * s * 0.1, -s * 0.08);
      b.add(rod(base, base.clone().multiplyScalar(rng.range(1, 1.7)).setZ(-s * rng.range(0.18, 0.46)), s * 0.009, 5, s * 0.003), METAL);
    }
    for (let i = 0; i < 8; i++) {
      b.add(block(s * rng.range(0.08, 0.2), s * 0.012, s * rng.range(0.1, 0.24), s * 0.004), rng.pick([MAIN, SECOND, TRIM]), {
        at: place(s * rng.range(-0.26, 0.26), s * rng.range(-0.22, 0.22), -s * rng.range(0.1, 0.5), { x: rng.range(-1, 1), y: rng.range(-1, 1), z: rng.range(-1, 1) }),
      });
    }
    b.add(block(s * 0.31, s * 0.05, s * 0.2, s * 0.01), WINDOWS, { at: at(0, s * 0.03, s * 0.2) });
    b.add(lathe([[s * 0.07, 0], [s * 0.09, s * 0.04], [s * 0.08, s * 0.1]], 12, false), TRIM, { at: at(0, 0, s * 0.42) });
    b.add(block(s * 0.06, s * 0.06, s * 0.02, 0.1), GLOW, { at: at(s * 0.05, 0, -s * 0.1) });
  },
};

export function objectModel(shape: ObjectShape): ShipModel {
  const b = new MeshBuilder();
  FORMS[shape.form](b, shape.size, new Random(shape.seed));
  const geometry = b.build();
  return { geometry, hardpoints: [], nozzles: [], cockpit: v(0, shape.size * 0.3, 0), bounds: geometry.boundingBox!.clone() };
}
