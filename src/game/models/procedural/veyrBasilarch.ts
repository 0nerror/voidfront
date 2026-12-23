import { Matrix4, Vector3 } from 'three';
import { Random } from '../../core/random';
import {
  at,
  block,
  Body,
  lathe,
  loft,
  MeshBuilder,
  place,
  plate,
  rectRing,
  rod,
  type Ring,
} from '../MeshBuilder';
import type { Hardpoint, ShipModel } from '../ShipModel';
import { paint, type Paint } from '../surface';

/*
 * VDS Basilarch, Dominion siege battleship. 720 m.
 * Silhouette: two armoured mandibles closing on a spinal siege lance, beetle-backed
 * shoulder carapace, a stepped throne-keep aft and a wall of engines. Built to be
 * recognised as a threat from its outline alone.
 */

const HULL = paint('primary', 'panels');
const RED = paint('secondary', 'panels');
const GOLD = paint('accent');
const GOLD_PANEL = paint('accent', 'panels');
const DARK = paint('trim', 'panels');
const VENT = paint('trim', 'louvers');
const METAL = paint('metal', 'panels');
const WINDOWS = paint('trim', 'windows');
const GLOW = paint('glow');

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

export function buildVeyrBasilarch(): ShipModel {
  const b = new MeshBuilder();
  const rng = new Random(1871);
  const hardpoints: Hardpoint[] = [];

  const keel = keelHull(b, rng);
  mandibles(b, rng);
  siegeLance(b);
  carapace(b);
  keep(b, rng);
  const nozzles = engines(b);

  const turrets: Array<[number, number, number, number]> = [
    [0, 47, -92, 1.15], [0, 60, -20, 1.25],
    [118, 38, 48, 1], [-118, 38, 48, 1], [128, 32, 128, 1], [-128, 32, 128, 1],
    [70, 33, -140, 0.8], [-70, 33, -140, 0.8],
  ];
  turrets.forEach(([x, y, z, s], i) => {
    turret(b, x, y, z, s);
    hardpoints.push({ id: `battery-${i}`, kind: 'turret', position: v(x, y + 9 * s, z - 26 * s), direction: v(0, 0, -1) });
  });
  hardpoints.push({ id: 'siege-lance', kind: 'gun', position: v(0, 0, -300), direction: v(0, 0, -1) });

  greebles(b, keel, rng);
  const geometry = b.build();
  return { geometry, hardpoints, nozzles, cockpit: v(0, 172, 186), bounds: geometry.boundingBox!.clone() };
}

function keelHull(b: MeshBuilder, rng: Random): Body {
  const st = (z: number, w: number, top: number, bot: number, deck: number) => ({
    z,
    half: [[0, top], [deck, top * 0.96], [w * 0.82, top * 0.5], [w, 4], [w, -6], [w * 0.74, -bot * 0.66], [w * 0.3, -bot], [0, -bot * 1.02]] as Array<[number, number]>,
  });
  const body = Body.fromHalfProfiles([
    st(-196, 20, 18, 18, 9),
    st(-160, 44, 32, 30, 18),
    st(-90, 62, 44, 42, 26),
    st(0, 74, 54, 54, 32),
    st(110, 80, 62, 60, 38),
    st(220, 76, 60, 56, 38),
    st(300, 62, 48, 46, 30),
  ]);
  b.add(body.solid(), HULL, { crease: 22 });
  const both = (z0: number, z1: number, u0: number, u1: number, lift: number, bevel: number, p: Paint) => {
    b.add(body.shell(body.atZ(z0), body.atZ(z1), u0, u1, lift, bevel), p, { crease: 22 });
    b.add(body.shell(body.atZ(z0), body.atZ(z1), 14 - u1, 14 - u0, lift, bevel), p, { crease: 22 });
  };
  // Overlapping crimson deck armour with gold ribs in the gaps
  let z = -176;
  while (z < 270) {
    const len = rng.range(42, 58);
    both(z, z + len - 9, 1.06, 2.05, 4.5, 3, RED);
    both(z + 5, z + len - 14, 2.2, 2.9, 3.2, 2, HULL);
    both(z + 4, z + len - 12, 4.15, 5.0, 3.5, 2, HULL);
    both(z + 4, z + len - 12, 5.1, 5.95, 3, 2, DARK);
    both(z + len - 7.5, z + len - 1.5, 0.0, 2.95, 5.5, 1.5, GOLD);
    z += len;
  }
  both(-150, 285, 3.12, 3.88, 1.6, 1, WINDOWS);
  // Ventral keel blade and hangar slot
  b.add(loft([rectRing(10, 26, 3, -110, 0, -46), rectRing(18, 52, 5, 40, 0, -72), rectRing(14, 40, 4, 200, 0, -68)]), RED, { crease: 20 });
  b.add(loft([rectRing(13, 8, 2, -120, 0, -60), rectRing(21, 10, 3, 40, 0, -99), rectRing(17, 8, 2, 204, 0, -89)]), GOLD_PANEL, { crease: 20 });
  for (const s of [-1, 1]) {
    b.add(block(5, 15, 74, 2), GOLD, { at: at(s * 77.5, -8, 168) });
    b.add(block(5, 9, 66, 1), GLOW, { at: at(s * 78.6, -8, 168) });
  }
  return body;
}

function mandibles(b: MeshBuilder, rng: Random): void {
  const r = (z: number, x: number, w: number, h: number, y = 0): Ring => rectRing(w, h, Math.min(w, h) * 0.3, z, x, y);
  const body = new Body([
    r(-372, 27, 3, 7, -3),
    r(-344, 36, 15, 20, -2),
    r(-290, 54, 30, 33, 0),
    r(-210, 74, 42, 44, 1),
    r(-120, 88, 48, 52, 2),
    r(-20, 86, 44, 54, 2),
    r(60, 72, 30, 40, 2),
  ]);
  b.add(body.solid(), HULL, { crease: 20, mirror: true });
  const shell = (s0: number, s1: number, u0: number, u1: number, lift: number, bevel: number, p: Paint) =>
    b.add(body.shell(s0, s1, u0, u1, lift, bevel), p, { crease: 20, mirror: true });
  shell(0.5, 1.75, 6.5, 8.6, 4, 2.5, RED);
  shell(1.9, 2.8, 6.4, 8.6, 5, 3, RED);
  shell(2.95, 3.9, 6.4, 8.6, 6, 3, RED);
  shell(4.05, 4.9, 6.4, 8.6, 5, 3, RED);
  shell(0.08, 0.42, 6.0, 10.0, 1.6, 0.8, GOLD);
  for (const s of [1.82, 2.87, 3.97]) shell(s - 0.045, s + 0.045, 5.9, 10.1, 6.5, 1, GOLD);
  shell(1.2, 2.75, 1.12, 1.88, 2.4, 1.2, WINDOWS);
  shell(3.0, 4.8, 1.12, 1.88, 2.4, 1.2, WINDOWS);
  shell(0.6, 2.7, 2.2, 3.8, 3, 2, DARK);
  shell(2.95, 4.8, 2.2, 3.8, 3, 2, METAL);
  shell(0.8, 2.7, 5.15, 5.85, 2, 1, VENT); // inner face, toward the lance
  // Conductor teeth along the inner jaw
  for (let i = 0; i < 6; i++) {
    const s = 0.75 + i * 0.42;
    const p = body.point(s, 5.5);
    b.add(block(16, 6, 9, 1.6, 0.8), GOLD, { at: at(p.x - 5, p.y, p.z), mirror: true });
    b.add(block(3, 3.6, 5, 0.8), GLOW, { at: at(p.x - 13.5, p.y, p.z), mirror: true });
  }
  for (let i = 0; i < 26; i++) {
    const s = rng.range(2, 5.2);
    const p = body.point(s, rng.range(1, 2.3));
    b.add(block(rng.range(4, 9), rng.range(2, 6), rng.range(6, 18), 1), i % 3 ? METAL : DARK, { at: at(p.x, p.y, p.z), mirror: true });
  }
}

function siegeLance(b: MeshBuilder): void {
  b.add(lathe([[13, -186], [13, -204], [9, -208], [9, -252], [11.5, -255], [11.5, -262], [7.5, -266], [7.5, -292], [10, -295], [10, -304], [6, -304]].map(([r, z]) => [r!, z!] as const).reverse(), 14), METAL, { crease: 20 });
  b.add(lathe([[5.6, -304.4], [5.4, -303]], 14), GLOW);
  for (const z of [-214, -226, -238, -272, -282]) {
    b.add(lathe([[8, z - 2.4], [11, z - 1.6], [11, z + 1.6], [8, z + 2.4]], 14), GOLD, { crease: 20 });
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(a) * 13;
    const y = Math.sin(a) * 13;
    b.add(rod(v(x, y, -186), v(x * 0.78, y * 0.78, -262), 2.1, 6), paint('trim'));
  }
}

function carapace(b: MeshBuilder): void {
  // Three overlapping wing-case plates per side, each a thick curved slab
  const layer = (z0: number, z1: number, reach: number, yRoot: number, droop: number, thick: number, sweep: number) => {
    const ring = (t: number): Ring => {
      const x = 44 + (reach - 44) * t;
      const y = yRoot - droop * t * t;
      const len = (z1 - z0) * (1 - 0.42 * t);
      const zc = z0 + sweep * t;
      const h = thick * (1 - 0.45 * t);
      return [
        v(x, y + h * 0.15, zc), v(x, y + h * 0.5, zc + len * 0.14), v(x, y + h * 0.5, zc + len * 0.86),
        v(x, y + h * 0.05, zc + len), v(x, y - h * 0.5, zc + len * 0.9), v(x, y - h * 0.5, zc + len * 0.1),
      ];
    };
    return new Body([ring(0), ring(0.4), ring(0.75), ring(1)]);
  };
  const specs = [
    layer(-70, 62, 152, 44, 22, 17, 44),
    layer(30, 160, 172, 46, 27, 17, 40),
    layer(126, 262, 160, 48, 25, 17, 34),
  ];
  for (const body of specs) {
    b.add(body.solid(), HULL, { crease: 16, mirror: true });
    const add = (s0: number, s1: number, u0: number, u1: number, lift: number, p: Paint) =>
      b.add(body.shell(s0, s1, u0, u1, lift, 2), p, { crease: 16, mirror: true });
    add(0.1, 0.95, 1.05, 1.95, 3.4, RED);
    add(1.08, 1.95, 1.05, 1.95, 3.4, RED);
    add(2.08, 2.8, 1.05, 1.95, 3, HULL);
    add(0.05, 2.95, 0.15, 0.85, 1.6, GOLD);     // gilded leading edge
    add(2.86, 2.99, 0.9, 2.1, 2.2, GOLD);
    add(0.1, 2.8, 2.15, 2.85, 1, VENT);
  }
}

function keep(b: MeshBuilder, rng: Random): void {
  const tier = (w: number, h: number, d: number, y: number, z: number, p: Paint, taper = 0.86) =>
    b.add(
      loft([rectRing(w, d, Math.min(w, d) * 0.18, 0), rectRing(w * taper, d * taper, Math.min(w, d) * 0.16, h)]),
      p,
      { at: new Matrix4().makeTranslation(0, y, z).multiply(new Matrix4().makeRotationX(-Math.PI / 2)), crease: 20 },
    );
  tier(82, 24, 128, 54, 196, HULL);
  tier(72, 6, 114, 77, 196, GOLD_PANEL, 0.98);
  tier(58, 28, 92, 82, 200, HULL);
  tier(50, 16, 81, 88, 200, WINDOWS, 1.02);
  tier(48, 5, 74, 109, 202, GOLD_PANEL, 0.98);
  tier(36, 30, 56, 113, 206, RED, 0.8);
  tier(34, 12, 52, 122, 206, WINDOWS, 0.95);
  tier(44, 6, 42, 142, 200, HULL, 0.94);
  // Bridge brow: a wide visor
  b.add(loft([rectRing(56, 9, 3, -14), rectRing(48, 13, 4, 10), rectRing(28, 11, 3, 30)]), HULL, { at: at(0, 153, 198) });
  b.add(block(50, 3.4, 3, 0.8), paint('glass'), { at: at(0, 153.5, 183.6) });
  // Crown vanes
  for (const [x, h, lean] of [[0, 58, 0], [14, 44, 0.2], [26, 30, 0.42]] as const) {
    const vane = loft([rectRing(2.4, 15, 1, 0), rectRing(1.6, 9, 0.6, h * 0.7), rectRing(0.8, 2.4, 0.3, h)]);
    const m = place(x, 156, 206, { z: -lean }).multiply(new Matrix4().makeRotationX(-Math.PI / 2 + 0.16));
    b.add(vane, GOLD, { at: m, mirror: x !== 0 });
  }
  // Flying buttresses from keep to hull
  for (const z of [150, 196, 242]) {
    b.add(loft([rectRing(7, 14, 2, 0), rectRing(5, 8, 1.6, 62)]), GOLD_PANEL, {
      at: place(74, 46, z, { y: -Math.PI / 2 }).multiply(new Matrix4().makeRotationX(-0.72)),
      mirror: true,
    });
  }
  for (let i = 0; i < 20; i++) {
    b.add(block(rng.range(3, 9), rng.range(3, 9), rng.range(4, 12), 1), i % 2 ? METAL : DARK, {
      at: at(rng.range(20, 36), rng.range(62, 84), rng.range(146, 252)),
      mirror: true,
    });
  }
  b.add(rod(v(9, 160, 214), v(11, 196, 220), 0.9, 5, 0.3), METAL, { mirror: true });
}

function engines(b: MeshBuilder): ShipModel['nozzles'] {
  const list: Array<[number, number, number, number]> = [
    [0, 20, 316, 1.25], [40, -6, 312, 1.0], [-40, -6, 312, 1.0], [0, -30, 310, 0.8],
    [108, 14, 268, 1.05], [-108, 14, 268, 1.05],
  ];
  b.add(block(122, 82, 26, 16, 0.94), DARK, { at: at(0, 0, 300) });
  b.add(block(128, 18, 14, 5), GOLD_PANEL, { at: at(0, 38, 298) });
  for (const s of [-1, 1]) {
    const pod = new Body([
      rectRing(16, 18, 5, 60, s * 104, 12), rectRing(42, 44, 12, 110, s * 108, 14),
      rectRing(48, 50, 14, 210, s * 108, 14), rectRing(42, 44, 13, 262, s * 108, 14),
    ]);
    b.add(pod.solid(), HULL, { crease: 20 });
    b.add(pod.shell(1.1, 1.95, 6.6, 8.4, 4, 2.5), RED, { crease: 20 });
    b.add(pod.shell(2.1, 2.9, 5.6, 9.4, 3, 2), GOLD_PANEL, { crease: 20 });
    b.add(pod.shell(1.1, 2.9, 2.2, 3.8, 3, 2), METAL, { crease: 20 });
  }
  for (const [x, y, z, s] of list) {
    const m = place(x, y, z, {}, s);
    b.add(lathe([[19, -8], [22, -4], [22, 8], [19, 12]], 20), GOLD, { at: m });
    b.add(lathe([[19, 6], [21, 20], [18, 38], [15.5, 38], [17, 22], [16, 12]], 20, false), paint('trim', 'louvers'), { at: m });
    b.add(lathe([[16.6, 18], [11, 22], [0.1, 24]], 20), GLOW, { at: m });
    for (let i = 0; i < 6; i++) {
      const rot = new Matrix4().makeRotationZ((i / 6) * Math.PI * 2);
      b.add(block(5, 4, 34, 1, 0.7), METAL, { at: m.clone().multiply(rot).multiply(at(0, 21, 18)) });
    }
  }
  return list.map(([x, y, z, s]) => ({ position: v(x, y, z + 34 * s), scale: s }));
}

function turret(b: MeshBuilder, x: number, y: number, z: number, s: number): void {
  const m = place(x, y, z, {}, s);
  const add = (soup: Parameters<MeshBuilder['add']>[0], p: Paint, local = new Matrix4()) =>
    b.add(soup, p, { at: m.clone().multiply(local), crease: 20 });
  const upright = new Matrix4().makeRotationX(-Math.PI / 2);
  add(lathe([[13, -8], [13, 3], [11, 4]], 14), GOLD, upright);
  add(loft([rectRing(12, 8, 2, -13, 0, 7), rectRing(19, 12, 3, -3, 0, 8.5), rectRing(18, 11, 3, 10, 0, 8), rectRing(12, 7, 2, 15, 0, 7)]), RED);
  add(plate([[-7, -8], [7, -8], [6, 8], [-6, 8]], 1.8, 0.8), HULL, at(0, 13.6, 0));
  for (const dx of [-4.6, 4.6]) {
    add(rod(v(dx, 8, -10), v(dx, 8.6, -34), 1.5, 8, 1.15), paint('metal'));
    add(rod(v(dx, 8, -10), v(dx, 8.2, -19), 2.3, 8, 2), paint('trim'));
    add(rod(v(dx, 8.5, -31), v(dx, 8.65, -36), 1.9, 8), paint('trim'));
  }
}

function greebles(b: MeshBuilder, keel: Body, rng: Random): void {
  // Machinery only in the recessed bands, so armour stays clean and the eye can rest
  for (let i = 0; i < 90; i++) {
    const s = rng.range(0.6, 5.7);
    const u = rng.pick([rng.range(3.0, 3.1), rng.range(3.9, 4.1), rng.range(5.95, 6.6)]);
    const p = keel.point(s, u);
    const size = v(rng.range(3, 9), rng.range(2, 6), rng.range(5, 20));
    b.add(block(size.x, size.y, size.z, 0.8), rng.pick([METAL, DARK, HULL]), { at: at(p.x, p.y, p.z), mirror: true });
  }
  for (let i = 0; i < 9; i++) {
    const p = keel.point(rng.range(1.5, 5.5), 0.02);
    b.add(block(rng.range(10, 24), rng.range(4, 9), rng.range(10, 24), 2, 0.8), i % 2 ? HULL : DARK, { at: at(0, p.y + 2, p.z) });
  }
  for (let i = 0; i < 7; i++) {
    const p = keel.point(rng.range(1.5, 5), rng.range(1, 1.8));
    b.add(rod(p, p.clone().add(v(rng.range(0, 6), rng.range(16, 34), 4)), 0.7, 5, 0.25), METAL, { mirror: true });
  }
}
