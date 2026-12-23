import type { ShipDef } from '@/data/schemas';
import type { Disposable } from '../core/Disposer';
import { loadGlbShip } from './GlbShipSource';
import { buildTerranHalberd } from './procedural/terranHalberd';
import { buildVeyrBasilarch } from './procedural/veyrBasilarch';
import type { ShipModel } from './ShipModel';

const PROCEDURAL: Record<string, () => ShipModel> = {
  'terran-halberd': buildTerranHalberd,
  'veyr-basilarch': buildVeyrBasilarch,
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

  dispose(): void {
    for (const entry of this.cache.values()) void entry.then((m) => m.geometry.dispose());
    this.cache.clear();
  }

  private async create(def: ShipDef): Promise<ShipModel> {
    if (def.model.kind === 'glb') return loadGlbShip(def.model.url, def.model.scale);
    const build = PROCEDURAL[def.model.id];
    if (!build) throw new Error(`Ship "${def.id}" uses unknown procedural model "${def.model.id}"`);
    return build();
  }
}
