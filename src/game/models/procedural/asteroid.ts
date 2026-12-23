import { IcosahedronGeometry, Vector3, type BufferGeometry } from 'three';
import { Random } from '../../core/random';
import { MeshBuilder } from '../MeshBuilder';
import { paint } from '../surface';

/** Unit-radius boulder: lumpy base, a few sliced planes and impact bowls. */
export function buildAsteroid(seed: number, detail = 4): BufferGeometry {
  const rng = new Random(seed);
  const source = new IcosahedronGeometry(1, detail);
  const position = source.getAttribute('position');
  const dir = () => new Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize();
  const waves = Array.from({ length: 7 }, () => ({ axis: dir().multiplyScalar(rng.range(1.2, 4.2)), phase: rng.range(0, 6.28), amp: rng.range(0.04, 0.13) }));
  const cuts = Array.from({ length: 6 }, () => ({ n: dir(), d: rng.range(0.66, 0.92) }));
  const craters = Array.from({ length: 5 }, () => ({ c: dir(), r: rng.range(0.22, 0.5) }));
  const squash = new Vector3(rng.range(0.7, 1.2), rng.range(0.6, 0.95), rng.range(0.9, 1.35));

  const soup: number[] = [];
  const p = new Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).normalize();
    const n = p.clone();
    let r = 1;
    for (const w of waves) r += Math.sin(n.dot(w.axis) + w.phase) * w.amp;
    for (const c of craters) {
      const d = n.distanceTo(c.c) / c.r;
      if (d < 1) r -= (1 - d * d) * c.r * 0.34;
      else if (d < 1.3) r += (1.3 - d) * 0.09;
    }
    p.multiplyScalar(r);
    for (const c of cuts) {
      const over = p.dot(c.n) - c.d;
      if (over > 0) p.addScaledVector(c.n, -over * 0.9);
    }
    p.multiply(squash);
    soup.push(p.x, p.y, p.z);
  }
  source.dispose();
  return new MeshBuilder().add(soup, paint('primary', 'rock'), { crease: 26 }).build();
}
