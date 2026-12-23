import { Matrix4, Vector3 } from 'three';
import { at, block, Body, lathe, loft, MeshBuilder, place, rectRing, rod, type Ring } from '../MeshBuilder';
import type { Hardpoint, ShipModel } from '../ShipModel';
import { paint } from '../surface';

/*
 * VI-9 Falx, Dominion interceptor. 12.3 m.
 * A sickle: wings run out, then hook forward past the cockpit into two gold-edged blades.
 * Black armour, crimson carapace and a crest of gold spines tie it to the Basilarch.
 */

const HULL = paint('primary', 'panels');
const RED = paint('secondary', 'panels');
const RED_PLAIN = paint('secondary');
const GOLD = paint('accent');
const DARK = paint('trim');
const VENT = paint('trim', 'louvers');
const METAL = paint('metal');
const GLASS = paint('glass');
const GLOW = paint('glow');

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

export function buildVeyrFalx(): ShipModel {
  const b = new MeshBuilder();
  fuselage(b);
  wings(b);
  engines(b);
  crest(b);

  const hardpoints: Hardpoint[] = [];
  for (const side of [-1, 1] as const) {
    const s = side < 0 ? 'l' : 'r';
    hardpoints.push({ id: `lance-${s}`, kind: 'gun', position: v(side * 1.2, -0.5, -6.3), direction: v(0, 0, -1) });
    hardpoints.push({ id: `rail-${s}`, kind: 'missile', position: v(side * 2.7, -0.35, -0.6), direction: v(0, 0, -1) });
  }
  const geometry = b.build();
  return {
    geometry,
    hardpoints,
    nozzles: [-1, 1].map((s) => ({ position: v(s * 0.82, 0.12, 5.3), scale: 0.85 })),
    cockpit: v(0, 0.85, -2.6),
    bounds: geometry.boundingBox!.clone(),
  };
}

function fuselage(b: MeshBuilder): void {
  const st = (z: number, y: number, w: number, top: number, bot: number) => ({
    z,
    half: [[0, y + top], [w * 0.5, y + top * 0.86], [w * 0.92, y + top * 0.3], [w, y], [w * 0.8, y - bot * 0.55], [w * 0.34, y - bot], [0, y - bot * 1.04]] as Array<[number, number]>,
  });
  const body = Body.fromHalfProfiles([
    st(-6.8, -0.32, 0.06, 0.05, 0.05),
    st(-5.4, -0.22, 0.34, 0.24, 0.2),
    st(-3.6, -0.08, 0.66, 0.5, 0.42),
    st(-1.6, 0.06, 1.02, 0.78, 0.62),
    st(0.8, 0.12, 1.32, 0.92, 0.72),
    st(3.0, 0.12, 1.3, 0.76, 0.66),
    st(4.4, 0.12, 1.04, 0.54, 0.5),
  ]);
  b.add(body.solid(), HULL, { crease: 24 });
  const z = (value: number) => body.atZ(value);
  const both = (z0: number, z1: number, u0: number, u1: number, lift: number, p = RED) => {
    b.add(body.shell(z(z0), z(z1), u0, u1, lift, 0.05), p, { crease: 22 });
    b.add(body.shell(z(z0), z(z1), 12 - u1, 12 - u0, lift, 0.05), p, { crease: 22 });
  };
  // Beetle-backed carapace in overlapping crimson plates
  both(-6.4, -5.1, 0.1, 2.8, 0.03, GOLD);
  both(-4.9, -3.75, 0.9, 2.85, 0.05);
  both(-1.35, 0.4, 0.12, 1.7, 0.09);
  both(0.55, 2.0, 0.12, 1.75, 0.12);
  both(2.15, 3.5, 0.12, 1.75, 0.09);
  both(-3.4, 3.2, 3.2, 4.4, 0.04, paint('trim', 'panels'));

  // Slit canopy, raked and narrow
  const glass = Body.fromHalfProfiles(
    ([[-4.3, 0.2, 0.05, 0.1], [-3.4, 0.34, 0.36, 0.3], [-2.4, 0.52, 0.44, 0.36], [-1.3, 0.72, 0.22, 0.26]] as const).map(([zz, y, h, w]) => ({
      z: zz,
      half: [[0, y + h], [w * 0.6, y + h * 0.78], [w, y], [0, y - 0.1]] as Array<[number, number]>,
    })),
  );
  b.add(glass.solid(), GLASS, { crease: 8 });
  for (const [z0, z1] of [[-3.5, -3.36], [-2.46, -2.32]] as const) {
    b.add(glass.shell(glass.atZ(z0), glass.atZ(z1), -1.95, 1.95, 0.03, 0.012), DARK, { crease: 20 });
  }

  // Lances slung under the chin
  b.add(loft([rectRing(0.3, 0.34, 0.08, -4.2, 1.2, -0.5), rectRing(0.46, 0.5, 0.12, -2.6, 1.2, -0.45), rectRing(0.4, 0.42, 0.1, 0.4, 1.15, -0.35)]), DARK, { mirror: true, crease: 20 });
  b.add(rod(v(0.45, -0.3, -2.9), v(1.2, -0.48, -3.3), 0.13, 6), METAL, { mirror: true });
  b.add(rod(v(1.2, -0.5, -4.1), v(1.2, -0.5, -6.0), 0.1, 8, 0.075), METAL, { mirror: true });
  b.add(rod(v(1.2, -0.5, -5.7), v(1.2, -0.5, -6.25), 0.14, 8, 0.12), GOLD, { mirror: true });
}

/** Six-point blade section; `edge` pushes the leading point down so light catches a facet. */
const blade = (x: number, y: number, z: number, chord: number, thick: number): Ring =>
  ([[0, -0.08], [0.22, 0.5], [0.66, 0.42], [1, 0], [0.66, -0.4], [0.22, -0.46]] as const).map(([c, t]) => v(x, y + t * thick, z + c * chord));

function wings(b: MeshBuilder): void {
  const wing = new Body([
    blade(0.9, 0.12, -1.2, 4.7, 0.62),
    blade(2.2, 0.3, 0.05, 3.5, 0.5),
    blade(3.6, 0.28, -0.35, 2.9, 0.38),
    blade(4.6, 0.02, -2.0, 2.5, 0.28),
    blade(5.15, -0.3, -4.1, 1.7, 0.18),
    blade(5.25, -0.52, -6.3, 0.35, 0.05),
  ]);
  b.add(wing.solid(), HULL, { crease: 18, mirror: true });
  const shell = (s0: number, s1: number, u0: number, u1: number, lift: number, p = RED) =>
    b.add(wing.shell(s0, s1, u0, u1, lift, 0.04), p, { crease: 18, mirror: true });
  shell(0.25, 1.05, 1.08, 1.92, 0.05);
  shell(1.15, 1.95, 1.08, 1.92, 0.05);
  shell(2.05, 3.0, 1.08, 1.92, 0.045);
  shell(3.1, 3.9, 1.08, 1.92, 0.035, RED_PLAIN);
  shell(0.2, 4.7, 0.06, 0.86, 0.025, GOLD); // cutting edge
  shell(0.3, 2.9, 2.12, 2.88, 0.03, paint('metal', 'panels'));
  shell(0.3, 2.4, 4.1, 4.9, 0.035, paint('trim', 'panels'));
  b.add(block(0.5, 0.08, 1.2, 0.03), VENT, { at: place(1.65, 0.62, 1.2, { z: 0.14 }), mirror: true });

  // Missile rails
  b.add(rod(v(2.7, -0.32, -1.5), v(2.7, -0.32, 1.1), 0.13, 8), METAL, { mirror: true });
  b.add(lathe([[0.01, -0.5], [0.11, -0.2], [0.14, 0.1]], 8), RED_PLAIN, { at: at(2.7, -0.32, -1.6), mirror: true });
  b.add(block(0.09, 0.3, 0.9, 0.03), DARK, { at: at(2.7, -0.08, -0.1), mirror: true });
  b.add(block(0.08, 0.08, 0.34, 0.02), GLOW, { at: at(4.62, 0.14, 0.2), mirror: true });
}

function engines(b: MeshBuilder): void {
  const x = 0.82;
  const y = 0.12;
  b.add(
    loft([rectRing(1.0, 1.0, 0.24, 1.6, x, y), rectRing(1.36, 1.3, 0.34, 2.8, x, y), rectRing(1.3, 1.26, 0.36, 4.3, x, y), rectRing(1.1, 1.08, 0.32, 4.9, x, y)]),
    paint('trim', 'panels'),
    { mirror: true, crease: 22 },
  );
  b.add(block(0.06, 0.5, 1.2, 0.02), VENT, { at: at(1.5, y, 3.5), mirror: true });
  const nozzle = at(x, y, 4.75);
  b.add(lathe([[0.56, 0], [0.62, 0.12], [0.6, 0.62], [0.5, 0.66], [0.46, 0.2]], 12, false), METAL, { at: nozzle, mirror: true });
  for (let i = 0; i < 6; i++) {
    const vane = new Matrix4().multiplyMatrices(nozzle, new Matrix4().makeRotationZ((i / 6) * Math.PI * 2));
    b.add(block(0.16, 0.08, 0.7, 0.02, 0.7), GOLD, { at: vane.multiply(at(0, 0.62, 0.4)), mirror: true });
  }
  b.add(lathe([[0.46, 0.2], [0.3, 0.3], [0.02, 0.34]], 12), GLOW, { at: nozzle, mirror: true });
}

function crest(b: MeshBuilder): void {
  // Three gold spines over the keel, tallest aft
  for (const [z, h, lean] of [[1.0, 0.95, 1.0], [2.2, 1.4, 1.25], [3.4, 1.9, 1.5]] as const) {
    b.add(loft([blade(0, 0, z, 1.0, 0.16), blade(0, 0, z + lean, 0.12, 0.02)].map((ring, i) => ring.map((p) => v(p.y, 0.75 + (i === 0 ? 0 : h), p.z)))), GOLD, { crease: 16 });
  }
  // Ventral keel blade
  b.add(loft([blade(0, 0, 1.4, 2.4, 0.2), blade(0, 0, 3.6, 0.8, 0.06)].map((ring, i) => ring.map((p) => v(p.y, i === 0 ? -0.5 : -1.5, p.z)))), RED_PLAIN, { crease: 16 });
}
