import { plate, type Soup } from './MeshBuilder';
import { transform } from './MeshBuilder';
import { Matrix4 } from 'three';

/** Angular stencil numerals as thin plates in the XZ plane, cap height 1, reading along +X. */
const SEGMENTS: Record<string, ReadonlyArray<readonly [number, number, number, number]>> = {
  // [x0, z0, x1, z1] rectangles inside a 0.6 x 1 cell, z grows downward
  '0': [[0, 0.08, 0.16, 0.92], [0.44, 0.08, 0.6, 0.92], [0.08, 0, 0.52, 0.16], [0.08, 0.84, 0.52, 1]],
  '1': [[0.24, 0, 0.42, 1], [0.08, 0.06, 0.24, 0.22]],
  '3': [[0, 0, 0.52, 0.16], [0.14, 0.42, 0.52, 0.58], [0, 0.84, 0.52, 1], [0.44, 0.08, 0.6, 0.92]],
  '4': [[0, 0, 0.16, 0.6], [0, 0.46, 0.6, 0.62], [0.4, 0, 0.56, 1]],
  '7': [[0, 0, 0.6, 0.16], [0.4, 0.16, 0.56, 1]],
};

export function numerals(text: string, height: number, thickness: number): Soup {
  const out: Soup = [];
  [...text].forEach((ch, i) => {
    const rects = SEGMENTS[ch];
    if (!rects) throw new Error(`No stencil glyph for "${ch}"`);
    for (const [x0, z0, x1, z1] of rects) {
      const p = plate([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], thickness / height, 0.001);
      out.push(...transform(p, new Matrix4().makeScale(height, height, height).multiply(new Matrix4().makeTranslation(i * 0.78, 0, 0))));
    }
  });
  return out;
}

/** Commonwealth insignia: a broken ring around two stacked chevrons. Unit radius, XZ plane. */
export function commonwealthInsignia(radius: number, thickness: number): Soup {
  const out: Soup = [];
  const t = thickness / radius;
  const arcs = 20;
  for (let i = 0; i < arcs; i++) {
    if (i % 5 === 4) continue; // four gaps: the four founding worlds
    const a0 = (i / arcs) * Math.PI * 2 + 0.16;
    const a1 = ((i + 1.02) / arcs) * Math.PI * 2 + 0.16;
    const pt = (r: number, a: number): [number, number] => [Math.cos(a) * r, Math.sin(a) * r];
    out.push(...plate([pt(0.78, a0), pt(1, a0), pt(1, a1), pt(0.78, a1)], t, 0.001));
  }
  for (const dz of [-0.24, 0.16]) {
    out.push(
      ...plate([[0, -0.3 + dz], [0.52, 0.18 + dz], [0.52, 0.42 + dz], [0, -0.04 + dz], [-0.52, 0.42 + dz], [-0.52, 0.18 + dz]], t, 0.001),
    );
  }
  return transform(out, new Matrix4().makeScale(radius, radius, radius));
}
