import { Matrix4, Vector3 } from 'three';
import { commonwealthInsignia, numerals } from '../glyphs';
import {
  at,
  block,
  Body,
  circleRing,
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
import { paint } from '../surface';

/*
 * CF-7 Halberd, Commonwealth multirole fighter. 15.6 m.
 * Read at a glance: long axe-head prow, narrow waist, two oversized engine blocks carried
 * outboard on exposed trusses, drooped wings ending in forward-reaching cannon booms.
 */

const HULL = paint('primary', 'panels');
const BLUE = paint('secondary', 'panels');
const BLUE_PLAIN = paint('secondary');
const DARK = paint('trim');
const VENT = paint('trim', 'louvers');
const METAL = paint('metal');
const METAL_PANEL = paint('metal', 'panels');
const AMBER = paint('accent');
const HAZARD = paint('accent', 'hazard');
const GLASS = paint('glass');
const GLOW = paint('glow');
const MARK = paint('marking');

export interface Station {
  z: number;
  y: number;
  topH: number;
  topW: number;
  chineW: number;
  chineY: number;
  botW: number;
  botH: number;
}

export const fuselageStations: Station[] = [
  { z: -8.6, y: -0.34, topH: 0.05, topW: 0.03, chineW: 0.1, chineY: 0, botW: 0.04, botH: 0.05 },
  { z: -7.6, y: -0.31, topH: 0.17, topW: 0.1, chineW: 0.36, chineY: 0, botW: 0.16, botH: 0.13 },
  { z: -5.6, y: -0.2, topH: 0.36, topW: 0.2, chineW: 0.7, chineY: -0.02, botW: 0.32, botH: 0.28 },
  { z: -4.2, y: -0.12, topH: 0.5, topW: 0.3, chineW: 0.88, chineY: -0.03, botW: 0.44, botH: 0.38 },
  { z: -2.0, y: -0.02, topH: 0.66, topW: 0.4, chineW: 1.04, chineY: -0.04, botW: 0.56, botH: 0.5 },
  { z: 0.2, y: 0.02, topH: 0.78, topW: 0.46, chineW: 0.98, chineY: -0.02, botW: 0.6, botH: 0.56 },
  { z: 2.4, y: 0.04, topH: 0.74, topW: 0.44, chineW: 0.8, chineY: 0, botW: 0.52, botH: 0.52 },
  { z: 4.4, y: 0.06, topH: 0.56, topW: 0.34, chineW: 0.6, chineY: 0, botW: 0.4, botH: 0.4 },
  { z: 5.6, y: 0.08, topH: 0.36, topW: 0.22, chineW: 0.38, chineY: 0, botW: 0.26, botH: 0.26 },
];

export const halfProfile = (s: Station): Array<[number, number]> => [
  [0, s.y + s.topH],
  [s.topW, s.y + s.topH * 0.97],
  [s.topW + (s.chineW - s.topW) * 0.62, s.y + s.topH * 0.5],
  [s.chineW, s.y + s.chineY + 0.05],
  [s.chineW * 0.985, s.y + s.chineY - 0.05],
  [s.botW + (s.chineW - s.botW) * 0.5, s.y - s.botH * 0.6],
  [s.botW, s.y - s.botH],
  [0, s.y - s.botH * 1.03],
];

/** Seven-point wing section, leading edge first. */
const wingRing = (x: number, y: number, z: number, chord: number, thick: number, cant = 0): Ring => {
  const pts: Array<[number, number]> = [
    [0, 0], [0.24, 0.5], [0.7, 0.44], [1, 0.08], [1, -0.08], [0.7, -0.4], [0.24, -0.46],
  ];
  return pts.map(([c, t]) => new Vector3(x + cant * t * thick, y + t * thick * (1 - Math.abs(cant)), z + c * chord));
};

const NACELLE_X = 1.98;
const NACELLE_Y = 0.14;

export function buildTerranHalberd(): ShipModel {
  const b = new MeshBuilder();
  const hardpoints: Hardpoint[] = [];
  const forward = new Vector3(0, 0, -1);
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

  fuselage(b);
  canopy(b);
  nacelles(b);
  wings(b);
  tails(b);

  // Chin cannon pair, recessed in cheek fairings
  for (const side of [-1, 1] as const) {
    b.add(block(0.34, 0.3, 2.3, 0.08), DARK, { at: at(side * 0.72, -0.34, -4.3) });
    b.add(rod(v(side * 0.74, -0.36, -5.3), v(side * 0.74, -0.36, -7.0), 0.075, 8), METAL);
    b.add(rod(v(side * 0.74, -0.36, -6.7), v(side * 0.74, -0.36, -7.15), 0.11, 8), DARK);
    hardpoints.push({ id: `chin-${side < 0 ? 'l' : 'r'}`, kind: 'gun', position: v(side * 0.74, -0.36, -7.2), direction: forward.clone() });
    hardpoints.push({ id: `boom-${side < 0 ? 'l' : 'r'}`, kind: 'gun', position: v(side * 6.5, -0.62, -3.4), direction: forward.clone() });
    for (const [i, x] of [3.45, 4.85].entries()) {
      hardpoints.push({ id: `pylon-${side < 0 ? 'l' : 'r'}${i}`, kind: 'missile', position: v(side * x, -0.85, 0.4), direction: forward.clone() });
    }
  }

  const geometry = b.build();
  return {
    geometry,
    hardpoints,
    nozzles: [-1, 1].map((s) => ({ position: v(s * NACELLE_X, NACELLE_Y, 6.55), scale: 1 })),
    cockpit: v(0, 0.92, -2.5),
    bounds: geometry.boundingBox!.clone(),
  };
}

function fuselage(b: MeshBuilder): void {
  const body = Body.fromHalfProfiles(fuselageStations.map((s) => ({ z: s.z, half: halfProfile(s) })));
  b.add(body.solid(), HULL, { crease: 24 });
  const z = (value: number) => body.atZ(value);
  const both = (z0: number, z1: number, u0: number, u1: number, lift: number, bevel: number, p = BLUE) => {
    b.add(body.shell(z(z0), z(z1), u0, u1, lift, bevel), p, { crease: 24 });
    b.add(body.shell(z(z0), z(z1), 14 - u1, 14 - u0, lift, bevel), p, { crease: 24 });
  };

  // Prow: blue axe-head blade plates over white, dark sensor collar
  both(-7.5, -5.75, 0.12, 2.86, 0.035, 0.05);
  both(-5.5, -4.35, 1.15, 2.86, 0.04, 0.05, HULL);
  both(-8.35, -7.62, 0.0, 6.6, 0.028, 0.02, DARK);
  both(-4.2, -2.1, 1.6, 2.9, 0.055, 0.06);
  both(-1.9, 0.0, 1.1, 2.9, 0.06, 0.06, HULL);
  both(0.2, 2.2, 1.1, 2.9, 0.05, 0.06, BLUE);
  both(-5.5, -2.4, 4.2, 5.8, 0.045, 0.05, HULL);
  both(-2.2, 1.6, 4.2, 5.8, 0.045, 0.05, METAL_PANEL);
  both(-4.0, 2.0, 6.1, 6.9, 0.04, 0.04, DARK);

  // Pitot, sensor blister, chin turret window
  b.add(rod(new Vector3(0, -0.34, -8.5), new Vector3(0, -0.34, -9.5), 0.028, 6, 0.012), METAL);
  b.add(lathe([[0.02, -0.26], [0.13, -0.2], [0.19, -0.05], [0.2, 0.1]], 10), GLASS, { at: place(0, -0.56, -5.9, { x: 0.35 }) });
  b.add(block(0.5, 0.12, 0.9, 0.05), DARK, { at: at(0, -0.6, -5.4) });

  // Dorsal spine running from canopy to tail, with vents and a data blister
  const spine = Body.fromHalfProfiles(
    [
      { z: -0.62, h: 0.62, w: 0.36, y: 0.62 },
      { z: 0.4, h: 0.62, w: 0.4, y: 0.68 },
      { z: 2.6, h: 0.44, w: 0.32, y: 0.66 },
      { z: 5.2, h: 0.18, w: 0.2, y: 0.4 },
    ].map(({ z: zz, h, w, y }) => ({
      z: zz,
      half: [[0, y + h], [w * 0.42, y + h * 0.94], [w, y + h * 0.3], [w * 1.05, y - 0.2], [0, y - 0.25]] as Array<[number, number]>,
    })),
  );
  b.add(spine.solid(), HULL, { crease: 24 });
  b.add(spine.shell(0.3, 1.7, -0.8, 0.8, 0.035, 0.04), BLUE_PLAIN, { crease: 20 });
  b.add(block(0.5, 0.12, 1.1, 0.04), VENT, { at: place(0, 1.05, 3.0, { x: 0.14 }) });
  b.add(rod(new Vector3(0.14, 1.2, 0.9), new Vector3(0.2, 1.72, 1.35), 0.02, 5, 0.008), METAL);

  // Reaction-control quads
  for (const [x, y, zz] of [[0.66, 0.06, -5.0], [0.62, 0.32, 3.6]] as const) {
    b.add(block(0.18, 0.2, 0.34, 0.04), DARK, { at: at(x, y, zz), mirror: true });
    b.add(block(0.05, 0.06, 0.09, 0.01), METAL, { at: at(x + 0.09, y, zz - 0.08), mirror: true });
    b.add(block(0.05, 0.06, 0.09, 0.01), METAL, { at: at(x + 0.09, y, zz + 0.08), mirror: true });
  }

  // Ejection warning blocks, hull number, insignia
  b.add(block(0.012, 0.16, 0.62, 0.002), HAZARD, { at: place(0.79, 0.27, -3.1, { z: 0.62 }), mirror: true });
  b.add(block(0.5, 0.36, 0.6, 0.08), DARK, { at: at(0, 0.08, 5.7) });
  b.add(lathe([[0.16, 0], [0.2, 0.22], [0.15, 0.26], [0.13, 0.05]], 10), METAL, { at: at(0, 0.1, 5.95) });
  b.add(lathe([[0.12, 0.02], [0.1, 0.08]], 10), paint('accent'), { at: at(0, 0.1, 6.0) });
}

function canopy(b: MeshBuilder): void {
  // Faceted armoured glass. Rings: half-profiles so frames can ride the same surface.
  const s = (z: number, y: number, h: number, w: number) => ({
    z,
    half: [[0, y + h], [w * 0.46, y + h * 0.9], [w * 0.92, y + h * 0.36], [w, y], [0, y - 0.12]] as Array<[number, number]>,
  });
  const glass = Body.fromHalfProfiles([
    s(-4.75, 0.2, 0.05, 0.12),
    s(-3.7, 0.32, 0.5, 0.42),
    s(-2.6, 0.48, 0.74, 0.52),
    s(-1.4, 0.58, 0.74, 0.5),
    s(-0.5, 0.62, 0.6, 0.42),
  ]);
  b.add(glass.solid(), GLASS, { crease: 8 });
  const rib = (z0: number, z1: number) =>
    b.add(glass.shell(glass.atZ(z0), glass.atZ(z1), -2.98, 2.98, 0.035, 0.012), DARK, { crease: 20 });
  rib(-3.78, -3.62);
  rib(-2.56, -2.42);
  rib(-1.36, -1.2);
  rib(-0.72, -0.42);
  for (const u of [2.86, -3.0]) b.add(glass.shell(0.05, 3.9, u, u + 0.14, 0.05, 0.01), DARK, { crease: 20 });
  b.add(glass.shell(0.1, 1.0, -0.12, 0.12, 0.03, 0.01), DARK, { crease: 20 });
  // Sill armour under the glass
  b.add(block(0.14, 0.18, 3.4, 0.05), BLUE_PLAIN, { at: place(0.56, 0.44, -2.35, { x: -0.09 }), mirror: true });
}

function nacelles(b: MeshBuilder): void {
  const x = NACELLE_X;
  const y = NACELLE_Y;
  const rings: Ring[] = [
    rectRing(1.24, 1.34, 0.3, -1.7, x, y),
    rectRing(1.44, 1.56, 0.36, -0.9, x, y),
    rectRing(1.66, 1.74, 0.44, 1.0, x, y),
    rectRing(1.62, 1.7, 0.46, 3.2, x, y),
    rectRing(1.4, 1.46, 0.44, 4.9, x, y),
  ];
  // Rake the intake lip: upper edge reaches forward
  for (const p of rings[0]!) p.z -= (p.y - y) * 0.75;
  const body = new Body(rings);
  b.add(body.solid(), HULL, { crease: 22, mirror: true });

  // Intake: dark throat, compressor face, splitter
  const lip = rings[0]!;
  const centre = lip.reduce((s, p) => s.add(p), new Vector3()).divideScalar(lip.length);
  const inset = (k: number, dz: number) => lip.map((p) => p.clone().sub(centre).multiplyScalar(k).add(centre).add(new Vector3(0, 0, dz)));
  b.add(loft([inset(1.05, 0.02), inset(1.08, -0.1), inset(0.97, -0.16), inset(0.84, -0.06)], true), BLUE_PLAIN, { crease: 20, mirror: true });
  b.add(loft([inset(0.8, -0.075), inset(0.78, -0.07)], true), DARK, { mirror: true });
  b.add(block(0.07, 1.02, 0.12, 0.02), METAL, { at: place(x, y, -1.86, { x: -0.62 }), mirror: true });
  b.add(block(0.98, 0.07, 0.12, 0.02), METAL, { at: at(x, y, -1.86), mirror: true });

  const shell = (s0: number, s1: number, u0: number, u1: number, lift: number, p = BLUE) =>
    b.add(body.shell(s0, s1, u0, u1, lift, 0.05), p, { crease: 22, mirror: true });
  shell(1.1, 2.55, 6.9, 8.1, 0.07);               // dorsal armour
  shell(0.25, 0.95, 6.95, 8.05, 0.05, HULL);
  shell(1.15, 2.5, 0.12, 1.88, 0.07, HULL);       // outer cheek
  shell(2.65, 3.75, 6.6, 8.4, 0.05, METAL_PANEL); // hot-section shroud
  shell(2.65, 3.75, 0.5, 2.5, 0.05, METAL_PANEL);
  shell(1.1, 2.9, 3.05, 3.95, 0.06, METAL_PANEL);
  shell(0.3, 0.9, 0.2, 1.8, 0.045, HAZARD);
  b.add(block(0.62, 0.07, 1.15, 0.03), VENT, { at: at(x, y + 0.93, 0.2), mirror: true });
  b.add(block(0.07, 0.62, 1.3, 0.03), VENT, { at: at(x + 0.84, y, 2.55), mirror: true });

  // Truss and plumbing between fuselage and engine
  const p = (px: number, py: number, pz: number) => new Vector3(px, py, pz);
  for (const z of [-0.6, 0.6, 1.8, 3.0]) {
    b.add(rod(p(0.6, 0.26, z), p(1.35, 0.34, z + 0.28), 0.1, 6), METAL, { mirror: true });
    b.add(rod(p(0.6, -0.2, z + 0.2), p(1.35, -0.12, z - 0.1), 0.085, 6), METAL, { mirror: true });
  }
  b.add(rod(p(1.1, 0.46, -0.9), p(1.08, 0.5, 3.8), 0.07, 6), AMBER, { mirror: true });
  b.add(rod(p(0.98, 0.3, -0.8), p(0.96, 0.32, 3.9), 0.055, 6), DARK, { mirror: true });
  b.add(plate([[0.85, -1.1], [1.4, -0.8], [1.4, 3.6], [0.75, 3.9]], 0.16, 0.04), DARK, { at: at(0, -0.06, 0), mirror: true });

  // Nozzle: collar, eight petals, stepped throat, incandescent core
  const nz = (m: Matrix4) => new Matrix4().makeTranslation(x, y, 4.9).multiply(m);
  b.add(lathe([[0.7, -0.05], [0.8, 0.02], [0.8, 0.3], [0.7, 0.4]], 16), DARK, { at: nz(new Matrix4()), mirror: true });
  for (let i = 0; i < 10; i++) {
    const petal = loft([rectRing(0.43, 0.09, 0.02, 0.32, 0, 0.72), rectRing(0.4, 0.1, 0.02, 1.0, 0, 0.72), rectRing(0.29, 0.06, 0.015, 1.68, 0, 0.56)]);
    b.add(petal, i % 2 ? METAL : DARK, { at: nz(new Matrix4().makeRotationZ((i / 10) * Math.PI * 2)), mirror: true, crease: 15 });
  }
  b.add(lathe([[0.66, 0.3], [0.62, 1.05], [0.52, 1.5], [0.46, 1.5], [0.5, 1.0], [0.52, 0.6]], 16, false), DARK, { at: nz(new Matrix4()), mirror: true });
  b.add(lathe([[0.5, 1.0], [0.36, 1.12], [0.02, 1.16]], 16), GLOW, { at: nz(new Matrix4()), mirror: true });
}

function wings(b: MeshBuilder): void {
  const wing = new Body([
    wingRing(2.6, 0.02, -0.15, 4.6, 0.5),
    wingRing(3.7, -0.12, 0.75, 3.75, 0.4),
    wingRing(5.0, -0.32, 1.75, 2.85, 0.3),
    wingRing(6.35, -0.58, 2.7, 1.95, 0.22),
  ]);
  b.add(wing.solid(), HULL, { crease: 18, mirror: true });
  const shell = (s0: number, s1: number, u0: number, u1: number, lift: number, p = BLUE) =>
    b.add(wing.shell(s0, s1, u0, u1, lift, 0.04), p, { crease: 18, mirror: true });
  shell(0.08, 0.9, 1.06, 1.94, 0.045, HULL);
  shell(1.05, 2.0, 1.06, 1.94, 0.045);           // broad blue chord band
  shell(2.12, 2.85, 1.06, 1.94, 0.035, HULL);
  shell(0.1, 1.45, 2.12, 2.9, 0.03, METAL_PANEL); // flaps
  shell(1.55, 2.8, 2.12, 2.9, 0.03, BLUE_PLAIN);
  shell(0.15, 2.8, 0.1, 0.8, 0.02, DARK);         // leading edge
  shell(0.1, 2.0, 5.1, 5.95, 0.04, METAL_PANEL);  // underside
  b.add(plate([[2.75, 0.1], [3.35, 0.6], [3.35, 1.3], [2.75, 1.0]], 0.05, 0.015), AMBER, { at: place(0, 0.27, 0, { z: -0.12 }), mirror: true });

  // Hull number to port, insignia to starboard
  b.add(numerals('07', 0.95, 0.03), MARK, { at: place(-4.72, 0.0, 2.05, { z: 0.15 }) });
  b.add(commonwealthInsignia(0.52, 0.03), paint('primary'), { at: place(4.32, 0.045, 2.55, { z: -0.15 }) });

  // Cannon booms: the halberd's reach
  const boom = new Body([
    rectRing(0.3, 0.34, 0.09, -1.0, 6.5, -0.62),
    rectRing(0.5, 0.56, 0.15, -0.2, 6.5, -0.62),
    rectRing(0.56, 0.62, 0.16, 2.2, 6.5, -0.62),
    rectRing(0.48, 0.52, 0.14, 4.4, 6.5, -0.62),
    rectRing(0.22, 0.26, 0.07, 5.5, 6.5, -0.62),
  ]);
  b.add(boom.solid(), HULL, { crease: 20, mirror: true });
  b.add(boom.shell(1.1, 2.7, 6.9, 8.1, 0.045, 0.04), BLUE, { crease: 20, mirror: true });
  b.add(boom.shell(1.15, 1.95, 0.15, 1.85, 0.04, 0.04), HAZARD, { crease: 20, mirror: true });
  b.add(boom.shell(2.1, 2.9, 0.15, 1.85, 0.04, 0.04), METAL_PANEL, { crease: 20, mirror: true });
  const p = (x: number, y: number, z: number) => new Vector3(x, y, z);
  b.add(rod(p(6.5, -0.62, -0.9), p(6.5, -0.62, -3.2), 0.1, 10, 0.085), METAL, { mirror: true });
  b.add(rod(p(6.5, -0.62, -1.0), p(6.5, -0.62, -1.9), 0.17, 10, 0.15), DARK, { mirror: true });
  b.add(rod(p(6.5, -0.62, -2.75), p(6.5, -0.62, -3.35), 0.145, 10), DARK, { mirror: true });
  b.add(rod(p(6.5, -0.86, -0.4), p(6.5, -0.76, -2.5), 0.05, 6), METAL, { mirror: true });
  b.add(block(0.1, 0.1, 0.32, 0.02), GLOW, { at: at(6.79, -0.62, 3.3), mirror: true });

  // Tip winglet, canted down and out
  const fin = loft([wingRing(6.55, -0.8, 2.6, 2.0, 0.14, 0.7), wingRing(7.0, -1.75, 3.9, 0.95, 0.07, 0.7)]);
  b.add(fin, BLUE_PLAIN, { crease: 18, mirror: true });

  // Pylons and missiles
  for (const [x, y, z] of [[3.45, -0.3, 1.0], [4.85, -0.5, 1.9]] as const) {
    b.add(loft([rectRing(0.12, 0.3, 0.03, z - 0.3, x, y - 0.12), rectRing(0.16, 0.34, 0.04, z + 0.4, x, y - 0.12), rectRing(0.1, 0.24, 0.03, z + 1.7, x, y - 0.1)]), DARK, { mirror: true });
    missile(b, x, y - 0.42, z - 0.5);
  }
}

function missile(b: MeshBuilder, x: number, y: number, z: number): void {
  const m = at(x, y, z);
  b.add(lathe([[0.02, -0.62], [0.09, -0.4], [0.13, -0.1], [0.13, 0.05]], 10), AMBER, { at: m, mirror: true });
  b.add(lathe([[0.135, 0.05], [0.135, 2.1], [0.1, 2.25]], 10), paint('primary'), { at: m, mirror: true });
  b.add(lathe([[0.142, 0.3], [0.142, 0.42]], 10), DARK, { at: m, mirror: true });
  b.add(lathe([[0.09, 2.25], [0.11, 2.36], [0.02, 2.3]], 8), DARK, { at: m, mirror: true });
  for (let i = 0; i < 4; i++) {
    const rot = new Matrix4().makeRotationZ(Math.PI / 4 + (i * Math.PI) / 2);
    const finPlate = plate([[0.1, 1.65], [0.34, 1.95], [0.34, 2.2], [0.1, 2.2]], 0.02, 0.004);
    b.add(finPlate, METAL, { at: m.clone().multiply(rot), mirror: true });
  }
}

function tails(b: MeshBuilder): void {
  const y0 = NACELLE_Y + 0.72;
  const tail = new Body([
    wingRing(NACELLE_X + 0.3, y0, 2.1, 2.7, 0.24, 0.92),
    wingRing(NACELLE_X + 0.72, y0 + 1.15, 3.35, 1.95, 0.16, 0.92),
    wingRing(NACELLE_X + 1.05, y0 + 2.05, 4.5, 1.2, 0.09, 0.92),
  ]);
  b.add(tail.solid(), HULL, { crease: 18, mirror: true });
  const outer = (s0: number, s1: number, u0: number, u1: number, p = BLUE) =>
    b.add(tail.shell(s0, s1, u0, u1, 0.025, 0.03), p, { crease: 18, mirror: true });
  outer(1.02, 1.95, 1.05, 2.9);
  outer(1.02, 1.95, 4.1, 5.95);
  outer(0.1, 0.9, 2.1, 2.9, METAL_PANEL);
  outer(0.1, 0.9, 4.1, 4.9, METAL_PANEL);
  b.add(rod(new Vector3(NACELLE_X + 1.05, y0 + 2.05, 4.4), new Vector3(NACELLE_X + 1.05, y0 + 2.05, 5.95), 0.06, 6), DARK, { mirror: true });
  b.add(block(0.07, 0.07, 0.2, 0.02), GLOW, { at: at(NACELLE_X + 1.05, y0 + 2.05, 6.0), mirror: true });

  const ventral = loft([wingRing(NACELLE_X + 0.25, NACELLE_Y - 0.78, 2.4, 2.1, 0.16, 0.9), wingRing(NACELLE_X + 0.6, NACELLE_Y - 1.65, 3.7, 1.0, 0.07, 0.9)]);
  b.add(ventral, BLUE_PLAIN, { crease: 18, mirror: true });
  b.add(loft([circleRing(0.05, 4.6, 6, 0, 0.7), circleRing(0.03, 6.4, 6, 0, 0.78)]), METAL);
}
