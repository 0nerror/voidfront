import type { CapitalShape, FighterShape } from '@/data/shapes';
import { at, block, lathe, loft, MeshBuilder, place, rectRing, rod } from '../MeshBuilder';
import type { ShipModel } from '../ShipModel';
import { paint } from '../surface';
import { capitalModel, fighterModel, paired, v } from './common';

/* The Builders: facets floating in formation round a light, joined by nothing you can see. */

const STONE = paint('primary', 'panels');
const DEEP = paint('secondary', 'panels');
const GOLD = paint('accent');
const GLOW = paint('glow');

/** A long six-sided shard, thickest a third of the way back. */
function shard(b: MeshBuilder, x: number, y: number, z: number, length: number, r: number, mirror: boolean, squash = 0.6): void {
  const ring = (k: number, t: number) => rectRing(r * 2 * k, r * 2 * k * squash, r * k * 0.5, z - length / 2 + length * t, x, y);
  b.add(loft([ring(0.05, 0), ring(0.7, 0.16), ring(1, 0.36), ring(0.6, 0.8), ring(0.06, 1)]), STONE, { mirror, crease: 14 });
  b.add(loft([ring(1.03, 0.33), ring(1.05, 0.36), ring(1.02, 0.39)]), GOLD, { mirror, crease: 14 });
}

function heart(b: MeshBuilder, z: number, r: number): void {
  b.add(lathe([[0.02, -r * 1.5], [r * 0.8, -r * 0.5], [r, 0], [r * 0.8, r * 0.5], [0.02, r * 1.5]], 8), GLOW, { at: at(0, 0, z), crease: 5 });
}

export function ancientFighter(s: FighterShape): ShipModel {
  const b = new MeshBuilder();
  const { length: L, beam: w, height: h } = s;
  heart(b, 0, h * 0.7);
  shard(b, 0, h * 0.9, -L * 0.04, L * 0.8, w * 0.7, false);
  shard(b, 0, -h * 0.9, L * 0.02, L * 0.66, w * 0.6, false);
  for (const g of s.wings) {
    const [x, y, z] = g.at;
    for (const t of [0.15, 0.55, 0.95]) {
      const scale = 1 + (g.tip - 1) * t;
      shard(b, x + g.span * t, y + g.rise * t, z + g.sweep * t + g.chord / 2, g.chord * scale * 1.25, g.thick * scale, paired(g), 0.4);
    }
    b.add(rod(v(0, 0, 0), v(x + g.span * 0.95, y + g.rise, z + g.sweep + g.chord / 2), 0.05, 5), GLOW, { mirror: paired(g) });
  }
  for (const { at: [x, y, z], radius: r } of s.engines) b.add(lathe([[0.02, -r], [r, 0], [0.02, r * 0.4]], 6), GLOW, { at: at(x, y, z), mirror: x !== 0, crease: 5 });
  for (const g of s.guns) b.add(rod(v(g.at[0], g.at[1], g.at[2] + g.length), v(...g.at), g.radius, 6, g.radius * 0.3), GOLD, { mirror: g.at[0] !== 0 });
  return fighterModel(b, s);
}

export function ancientCapital(s: CapitalShape): ShipModel {
  const b = new MeshBuilder();
  const { length: L, beam: w, height: h } = s;
  heart(b, 0, h * 0.42);
  shard(b, 0, 0, -L * 0.33, L * 0.34, h * 0.4, false, 1);
  shard(b, 0, 0, L * 0.33, L * 0.34, h * 0.4, false, 1);
  const petals = 8;
  for (let i = 0; i < petals; i++) {
    const m = place(0, 0, 0, { z: (i / petals) * Math.PI * 2 });
    const far = i % 2 ? 0.86 : 0.62;
    const ring = (k: number, z: number, y: number) => rectRing(w * 0.36 * k, h * 0.16 * k, h * 0.05 * k, z, 0, y);
    b.add(loft([ring(0.06, -L * 0.42, h * 0.5), ring(0.7, -L * 0.2, h * far), ring(1, 0, h * far * 1.1), ring(0.7, L * 0.18, h * far), ring(0.08, L * 0.36, h * 0.6)]), i % 2 ? DEEP : STONE, { at: m, crease: 14 });
    b.add(block(w * 0.05, h * 0.04, L * 0.3, h * 0.01), GLOW, { at: m.clone().multiply(at(0, h * (far * 1.1 + 0.075), 0)) });
    b.add(block(w * 0.4, h * 0.03, L * 0.02, h * 0.005), GOLD, { at: m.clone().multiply(at(0, h * (far * 1.1 + 0.08), 0)) });
  }
  for (const { at: [x, y, z], radius: r } of s.engines) b.add(lathe([[0.02, -r], [r, 0], [0.02, r * 0.4]], 8), GLOW, { at: at(x, y, z), mirror: x !== 0, crease: 5 });
  return capitalModel(b, s);
}
