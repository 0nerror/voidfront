import { Vector3, type BufferGeometry } from 'three';
import type { ShipDef } from '@/data/schemas';
import type { Disposable } from '../core/Disposer';
import { loadGlbShip } from './GlbShipSource';
import { buildFromKit } from './kits';
import { buildHalberdCockpit } from './procedural/halberdCockpit';
import { buildTerranHalberd } from './procedural/terranHalberd';
import { buildVeyrBasilarch } from './procedural/veyrBasilarch';
import { buildVeyrFalx } from './procedural/veyrFalx';
import type { ShipModel } from './ShipModel';

const PROCEDURAL: Record<string, () => ShipModel> = {
  'terran-halberd': buildTerranHalberd,
  'veyr-basilarch': buildVeyrBasilarch,
  'veyr-falx': buildVeyrFalx,
};

/** Build a ship that needs no files. Null for those that do. */
export function buildModel(def: ShipDef): ShipModel | null {
  if (def.model.kind === 'glb') return null;
  if (def.model.kind === 'kit') return buildFromKit(def.model);
  const build = PROCEDURAL[def.model.id];
  if (!build) throw new Error(`Ship "${def.id}" uses unknown procedural model "${def.model.id}"`);
  return build();
}

/** Where the pilot's eyes are in every cockpit model. */
export const COCKPIT_EYE = new Vector3(0, 0.92, -2.5);

/** Interiors seen from the pilot's seat, in the same space as the ship they belong to. */
const COCKPITS: Record<string, () => BufferGeometry> = {
  'halberd-cockpit': buildHalberdCockpit,
};

/** Builds or loads each ship model once and shares its geometry between every instance. */
export class ModelLibrary implements Disposable {
  private readonly cache = new Map<string, Promise<ShipModel>>();

  load(def: ShipDef): Promise<ShipModel> {
    let entry = this.cache.get(def.id);
    if (!entry) {
      entry = this.create(def);
      this.cache.set(def.id, entry);
    }
    return entry;
  }

  /** The ship's cockpit interior, or null if it has none. The caller owns the geometry. */
  cockpit(def: ShipDef): BufferGeometry | null {
    const id = def.camera.cockpit;
    if (!id) return null;
    const build = COCKPITS[id];
    if (!build) throw new Error(`Ship "${def.id}" uses unknown cockpit "${id}"`);
    return build();
  }

  dispose(): void {
    for (const entry of this.cache.values()) void entry.then((m) => m.geometry.dispose());
    this.cache.clear();
  }

  private async create(def: ShipDef): Promise<ShipModel> {
    return def.model.kind === 'glb' ? loadGlbShip(def.model.url, def.model.scale) : buildModel(def)!;
  }
}
