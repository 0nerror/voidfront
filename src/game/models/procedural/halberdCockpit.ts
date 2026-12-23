import { Vector3, type BufferGeometry } from 'three';
import { lerp } from '../../core/math';
import { at, block, Body, loft, MeshBuilder, place, rectRing, rod } from '../MeshBuilder';
import { paint } from '../surface';
import { fuselageStations, halfProfile, type Station } from './terranHalberd';

const HULL = paint('primary', 'panels');
const BLUE = paint('secondary', 'panels');
const FRAME = paint('trim');
const VENT = paint('trim', 'louvers');
const METAL = paint('metal');
const AMBER = paint('accent');
const GLOW = paint('glow');

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

/**
 * What a Halberd pilot sees: the prow ahead, a low instrument deck, and two canopy bows.
 * Built around the model's cockpit point (0, 0.92, -2.5) and kept low and thin, because
 * every part of it hides sky.
 */
export function buildHalberdCockpit(): BufferGeometry {
  const b = new MeshBuilder();
  prow(b);
  deck(b);
  canopy(b);
  return b.build();
}

function prow(b: MeshBuilder): void {
  const ahead = fuselageStations.filter((s) => s.z <= -4.2);
  const [near, far] = [fuselageStations[4]!, fuselageStations[3]!];
  const cut = 0.4;
  const mid = Object.fromEntries(
    (Object.keys(far) as Array<keyof Station>).map((k) => [k, lerp(far[k], near[k], cut)]),
  ) as unknown as Station;
  const body = Body.fromHalfProfiles([...ahead, mid].map((s) => ({ z: s.z, half: halfProfile(s) })));
  b.add(body.solid(), HULL, { crease: 24 });
  for (const [z0, z1] of [[-7.5, -5.75], [-5.5, -4.3]] as const) {
    for (const [u0, u1] of [[0.12, 2.86], [11.14, 13.88]] as const) {
      b.add(body.shell(body.atZ(z0), body.atZ(z1), u0, u1, 0.035, 0.05), BLUE, { crease: 24 });
    }
  }
  b.add(rod(v(0, -0.34, -8.5), v(0, -0.34, -9.5), 0.028, 6, 0.012), METAL);
}

function deck(b: MeshBuilder): void {
  // Coaming: a dark hood that keeps sun off the instruments
  b.add(loft([rectRing(0.9, 0.12, 0.05, -3.56, 0, 0.4), rectRing(1.1, 0.18, 0.06, -3.34, 0, 0.4), rectRing(1.16, 0.14, 0.05, -3.16, 0, 0.39)]), FRAME, { crease: 20 });
  b.add(block(0.26, 0.05, 0.26, 0.02), METAL, { at: at(0, 0.495, -3.36) });
  b.add(block(0.18, 0.02, 0.24, 0.008), VENT, { at: at(0.38, 0.485, -3.34), mirror: true });
  // Three small screens in bezels along the hood's trailing edge
  for (const [x, w, y] of [[-0.27, 0.17, 0.485], [0, 0.22, 0.505], [0.27, 0.17, 0.485]] as const) {
    b.add(block(w, 0.1, 0.05, 0.015), FRAME, { at: place(x, y, -3.17, { x: -0.55 }) });
    b.add(block(w - 0.05, 0.05, 0.012, 0.004), GLOW, { at: place(x, y + 0.012, -3.145, { x: -0.55 }) });
  }
  b.add(block(0.05, 0.03, 0.04, 0.008), AMBER, { at: at(0.42, 0.49, -3.18), mirror: true });
  b.add(block(1.1, 0.5, 0.1, 0.03), FRAME, { at: place(0, 0.12, -3.12, { x: -0.35 }) });
  // Side sills with grab rails
  b.add(loft([rectRing(0.14, 0.18, 0.05, -3.5, 0.62, 0.4), rectRing(0.2, 0.24, 0.06, -2.4, 0.74, 0.36), rectRing(0.2, 0.24, 0.06, -1.4, 0.74, 0.36)]), FRAME, { crease: 20, mirror: true });
  b.add(rod(v(0.6, 0.53, -3.2), v(0.68, 0.53, -2.5), 0.012, 6), AMBER, { mirror: true });
}

function canopy(b: MeshBuilder): void {
  // Forward bow: two raked posts meeting a short header
  const foot = v(0.62, 0.46, -3.46);
  const shoulder = v(0.5, 1.2, -3.0);
  const crown = v(0.2, 1.5, -2.72);
  b.add(rod(foot, shoulder, 0.026, 6), FRAME, { mirror: true });
  b.add(rod(shoulder, crown, 0.026, 6), FRAME, { mirror: true });
  b.add(rod(v(-0.2, 1.5, -2.72), crown, 0.026, 6), FRAME);
  b.add(rod(shoulder, v(0.62, 1.1, -1.6), 0.02, 6), FRAME, { mirror: true });
  b.add(block(0.06, 0.06, 0.06, 0.018), METAL, { at: at(shoulder.x, shoulder.y, shoulder.z), mirror: true });
}
