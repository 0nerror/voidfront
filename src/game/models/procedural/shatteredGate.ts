import { Matrix4, Vector3, type BufferGeometry } from 'three';
import { Random } from '../../core/random';
import { block, loft, MeshBuilder, transform, type Ring, type Soup } from '../MeshBuilder';
import { paint, type Paint } from '../surface';

const STONE = paint('primary', 'veins');
const PLATE = paint('secondary', 'panels');
const GOLD = paint('accent');
const GLOW = paint('glow');

/** A curved block of the ring. Radius 1 = inner aperture; built around +Z. */
function arcBlock(a0: number, a1: number, r0: number, r1: number, depth: number, chamfer: number, steps: number): Soup {
  const rings: Ring[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const d = depth / 2;
    const profile: Array<[number, number]> = [
      [r0 + chamfer, d], [r1 - chamfer, d], [r1, d - chamfer], [r1, -d + chamfer],
      [r1 - chamfer, -d], [r0 + chamfer, -d], [r0, -d + chamfer], [r0, d - chamfer],
    ];
    rings.push(profile.map(([r, z]) => new Vector3(c * r, s * r, z)));
  }
  return loft(rings);
}

/**
 * The Shattered Gate: sixteen keystone segments, several gone, several adrift. Whatever
 * broke it pushed outward from the lower left, and the wreckage still shows the direction.
 */
export function buildShatteredGate(): BufferGeometry {
  const b = new MeshBuilder();
  const rng = new Random(9001);
  const count = 16;
  const wound = Math.PI * 1.22;
  const seg = (Math.PI * 2) / count;
  const missing = new Set([9, 10]);

  for (let i = 0; i < count; i++) {
    const a0 = i * seg + 0.016;
    const a1 = (i + 1) * seg - 0.016;
    const mid = (a0 + a1) / 2;
    let away = Math.abs(mid - wound);
    if (away > Math.PI) away = Math.PI * 2 - away;
    const hurt = Math.max(0, 1 - away / 1.15);
    const m = new Matrix4();
    if (missing.has(i)) {
      shards(b, rng, mid, 9);
      continue;
    }
    if (hurt > 0) {
      const push = hurt * 0.34;
      const dir = new Vector3(Math.cos(mid), Math.sin(mid), 0);
      const pivot = dir.clone().multiplyScalar(1.12);
      m.makeTranslation(dir.x * push, dir.y * push, rng.range(-0.12, 0.12) * hurt)
        .multiply(new Matrix4().makeTranslation(pivot.x, pivot.y, 0))
        .multiply(new Matrix4().makeRotationZ(rng.range(-0.35, 0.35) * hurt))
        .multiply(new Matrix4().makeRotationX(rng.range(-0.5, 0.5) * hurt))
        .multiply(new Matrix4().makeTranslation(-pivot.x, -pivot.y, 0));
      shards(b, rng, mid, 4);
    }
    const add = (s: Soup, p: Paint) => b.add(s, p, { at: m, crease: 24 });
    add(arcBlock(a0, a1, 1.02, 1.22, 0.2, 0.028, 4), STONE);
    add(arcBlock(a0 + 0.03, a1 - 0.03, 1.2, 1.27, 0.13, 0.018, 4), PLATE);
    add(arcBlock(a0 + 0.05, a1 - 0.05, 1.05, 1.18, 0.225, 0.02, 4), PLATE);
    add(arcBlock(mid - 0.055, mid + 0.055, 0.985, 1.32, 0.25, 0.02, 2), i % 4 === 0 ? GOLD : STONE);
    add(arcBlock(a0 + 0.05, a1 - 0.05, 1.004, 1.03, 0.07, 0.006, 4), GLOW);
    if (i % 4 === 0) {
      const spire = loft([
        [[-0.05, -0.05], [0.05, -0.05], [0.05, 0.05], [-0.05, 0.05]].map(([x, y]) => new Vector3(1.3, x!, y!)),
        [[-0.03, -0.035], [0.03, -0.035], [0.03, 0.035], [-0.03, 0.035]].map(([x, y]) => new Vector3(1.5, x!, y!)),
        [[-0.004, -0.004], [0.004, -0.004], [0.004, 0.004], [-0.004, 0.004]].map(([x, y]) => new Vector3(1.78, x!, y!)),
      ]);
      add(transform(spire, new Matrix4().makeRotationZ(mid)), PLATE);
    }
  }
  return b.build();
}

function shards(b: MeshBuilder, rng: Random, angle: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const a = angle + rng.range(-0.3, 0.3);
    const r = rng.range(1.08, 1.75);
    const s = rng.range(0.015, 0.075);
    const m = new Matrix4()
      .makeTranslation(Math.cos(a) * r, Math.sin(a) * r, rng.range(-0.2, 0.2))
      .multiply(new Matrix4().makeRotationZ(rng.range(0, 6.28)))
      .multiply(new Matrix4().makeRotationX(rng.range(0, 6.28)));
    b.add(block(s * rng.range(0.6, 1.4), s, s * rng.range(1, 2.4), s * 0.2, rng.range(0.3, 0.9)), i % 3 ? STONE : PLATE, { at: m });
  }
}

