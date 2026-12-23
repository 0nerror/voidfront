import type { BufferGeometry } from 'three';
import { at, block, lathe, loft, MeshBuilder, rectRing, rod } from './MeshBuilder';
import { rotX, v } from './kits/common';
import { paint } from './surface';

export interface TurretModel {
  /** Fixed ring. +Y out of the deck. */
  mount: BufferGeometry;
  /** Head and barrels, pointing along -Z, pivoting on the origin. */
  gun: BufferGeometry;
}

/** Pivot height above the deck, in turret units. */
export const PIVOT = 1.7;
const built = new Map<string, TurretModel>();

/** One turret unit is about a metre and a half: barrels reach 7 of them. Shared and never disposed. */
export function turretModel(faction: string): TurretModel {
  let model = built.get(faction);
  if (!model) built.set(faction, (model = faction === 'sylari' || faction === 'ancient' ? grown() : forged(faction)));
  return model;
}

function forged(faction: string): TurretModel {
  const mount = new MeshBuilder();
  mount.add(lathe([[3.4, -2], [3.4, 0.5], [2.8, 0.9], [0.1, 0.95]], 14), paint('trim', 'panels'), { at: rotX(-Math.PI / 2), crease: 20 });
  mount.add(lathe([[3.42, 0], [3.6, 0.2], [3.6, 0.42], [3.42, 0.55]], 14), paint('accent'), { at: rotX(-Math.PI / 2) });
  const gun = new MeshBuilder();
  const slope = faction === 'veyr' ? 0.5 : 0.8;
  gun.add(loft([rectRing(3.4 * slope, 1.5, 0.4, -3.4), rectRing(5.2, 2.6, 0.6, -0.8, 0, 0.1), rectRing(4.8, 2.4, 0.6, 2.4), rectRing(3.2, 1.6, 0.4, 3.4)]), paint('secondary', 'panels'), { crease: 20 });
  gun.add(block(2.6, 0.4, 2.6, 0.15), paint('primary', 'panels'), { at: at(0, 1.4, 0.8) });
  for (const x of [-1.3, 1.3]) {
    gun.add(rod(v(x, 0, -2.6), v(x, 0, -8), 0.4, 8, 0.32), paint('metal'));
    gun.add(rod(v(x, 0, -2.6), v(x, 0, -4.8), 0.66, 8, 0.58), paint('trim'));
    gun.add(rod(v(x, 0, -7.3), v(x, 0, -8.3), 0.54, 8), paint('trim'));
  }
  return { mount: mount.build(), gun: gun.build() };
}

function grown(): TurretModel {
  const mount = new MeshBuilder();
  mount.add(lathe([[3.6, -2], [3.2, 0.2], [2.2, 1.0], [0.1, 1.1]], 18), paint('metal'), { at: rotX(-Math.PI / 2), crease: 45 });
  const gun = new MeshBuilder();
  gun.add(lathe([[0.1, -2.6], [1.7, -1.4], [2.3, 0.2], [1.6, 2], [0.1, 3]], 16), paint('secondary', 'veins'), { crease: 45 });
  gun.add(lathe([[2.34, 0], [2.42, 0.2], [2.3, 0.45]], 16), paint('glow'), { crease: 45 });
  gun.add(rod(v(0, 0, -1.6), v(0, 0, -8), 0.75, 10, 0.16), paint('metal'), { crease: 45 });
  return { mount: mount.build(), gun: gun.build() };
}
