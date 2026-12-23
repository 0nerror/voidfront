import type { BufferGeometry } from 'three';
import { Random } from '../core/random';
import { at, block, lathe, MeshBuilder, place, rod } from '../models/MeshBuilder';
import { rotX, v } from '../models/kits/common';
import { paint } from '../models/surface';

const PLATE = paint('primary', 'panels');
const DARK = paint('trim', 'panels');
const VENT = paint('trim', 'louvers');
const STEEL = paint('metal', 'panels');
const COLOUR = paint('secondary', 'panels');
const HAZARD = paint('accent', 'hazard');
const LIGHT = paint('glow');

/** A flight bay open to space at the front (-Z). The deck is y = 0 and a ship stands on the origin. */
export function buildBay(): BufferGeometry {
  const b = new MeshBuilder();
  const rng = new Random(606);
  const [half, height, back, front] = [27, 25, 34, -40];
  const depth = back - front;

  // Deck in plates, with a raised pad and a lit launch strip
  for (let i = 0; i < 7; i++) {
    const z = front + (depth * (i + 0.5)) / 7;
    b.add(block(half * 2, 1.2, depth / 7 - 0.35, 0.12), i % 2 ? DARK : PLATE, { at: at(0, -1.4, z) });
  }
  b.add(lathe([[0.1, 0], [11.4, 0], [12, -0.5], [12, -0.9]], 40), DARK, { at: rotX(-Math.PI / 2), crease: 20 });
  b.add(lathe([[12.1, -0.62], [13.1, -0.62], [13.1, -0.9], [12.1, -0.9]], 40), HAZARD, { at: rotX(-Math.PI / 2) });
  for (let i = 0; i < 12; i++) b.add(block(0.5, 0.14, 1.6, 0.05), LIGHT, { at: place(0, 0, 0, { y: (i / 12) * Math.PI * 2 }).multiply(at(0, -0.02, 10.6)) });
  for (const x of [-3.4, 3.4]) for (let i = 0; i < 8; i++) b.add(block(0.4, 0.12, 1.5, 0.05), LIGHT, { at: at(x, -0.78, -15 - i * 3) });

  // Ribs, wall panels between them, and a gantry overhead
  const ribs = 6;
  for (let i = 0; i <= ribs; i++) {
    const z = front + (depth * i) / ribs;
    for (const s of [1, -1]) {
      b.add(rod(v(s * half, -1, z), v(s * half, height * 0.66, z), 1.1, 6), STEEL);
      b.add(rod(v(s * half, height * 0.62, z), v(s * half * 0.6, height, z), 1.1, 6), STEEL);
      b.add(block(0.5, 5, 0.5, 0.1), LIGHT, { at: at(s * (half - 1.1), 8, z) });
    }
    b.add(rod(v(-half * 0.62, height, z), v(half * 0.62, height, z), 1.1, 6), STEEL);
    if (i === ribs) continue;
    const c = z + depth / ribs / 2;
    const w = depth / ribs - 2;
    for (const s of [1, -1]) {
      b.add(block(0.8, 6.4, w, 0.2), i % 2 ? COLOUR : PLATE, { at: at(s * (half + 0.4), 3, c) });
      b.add(block(0.7, 5.2, w, 0.2), i % 2 ? VENT : DARK, { at: at(s * (half + 0.6), 9.6, c) });
      b.add(block(0.8, 5, w, 0.2), PLATE, { at: place(s * half * 0.83, height * 0.86, c, { z: s * 0.86 }) });
    }
    b.add(block(half * 1.1, 0.6, w, 0.2), DARK, { at: at(0, height + 0.9, c) });
    b.add(block(5, 0.3, 1, 0.1), LIGHT, { at: at(i % 2 ? 8 : -8, height + 0.4, c) });
  }
  // Rear wall and doors
  b.add(block(half * 2.1, height + 4, 1, 0.2), DARK, { at: at(0, height / 2 - 1, back + 1.4) });
  for (const x of [-7.2, 7.2]) {
    b.add(block(13.8, 15, 0.8, 0.4), PLATE, { at: at(x, 6.6, back + 0.7) });
    b.add(block(11, 1.4, 0.4, 0.1), HAZARD, { at: at(x, 2, back + 0.2) });
    b.add(block(9, 5, 0.4, 0.2), COLOUR, { at: at(x, 8.4, back + 0.2) });
  }
  b.add(block(30, 0.5, 0.5, 0.1), LIGHT, { at: at(0, 15, back + 0.2) });

  // The clutter that says people work here
  for (let i = 0; i < 16; i++) {
    const s = rng.sign();
    const size = rng.range(1.2, 2.6);
    const x = s * rng.range(17, 23);
    const z = rng.range(-26, 30);
    b.add(block(size, size * 0.8, size * 1.3, 0.12), rng.pick([COLOUR, PLATE, HAZARD, STEEL]), { at: place(x, -0.8 + size * 0.4, z, { y: rng.range(-0.5, 0.5) }) });
    if (rng.next() < 0.4) b.add(block(size * 0.8, size * 0.6, size, 0.1), rng.pick([DARK, STEEL]), { at: place(x, -0.8 + size * 1.1, z, { y: rng.range(-0.6, 0.6) }) });
  }
  for (const [x, z] of [[-17, 6], [-17.6, 9.4], [18, -4]] as const) {
    b.add(lathe([[0.9, -1.9], [1.2, -1.6], [1.2, 1.6], [0.9, 1.9]], 14), rng.pick([COLOUR, STEEL]), { at: at(x, 1.1, z).multiply(rotX(-Math.PI / 2)) });
  }
  // Boarding stair and a loading arm
  for (let i = 0; i < 6; i++) b.add(block(2.6, 0.25, 0.8, 0.05), HAZARD, { at: at(-15, i * 0.5 - 0.4, -6 + i * 0.7) });
  b.add(rod(v(16, -0.8, 14), v(16, 9, 14), 0.7, 8), STEEL);
  b.add(rod(v(16, 9, 14), v(8, 12, 12), 0.5, 8), COLOUR);
  b.add(rod(v(8, 12, 12), v(7, 9, 11), 0.22, 6), STEEL);
  b.add(block(1.4, 0.8, 1.4, 0.2), HAZARD, { at: at(7, 8.7, 11) });
  return b.build();
}
