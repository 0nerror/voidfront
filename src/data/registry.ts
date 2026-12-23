import { z } from 'zod';
import {
  environmentSchema,
  factionSchema,
  labShotSchema,
  lightingSchema,
  shipSchema,
  type EnvironmentDef,
  type FactionDef,
  type LabShotDef,
  type LightingDef,
  type ShipDef,
} from './schemas';

type JsonModules = Record<string, unknown>;

/** Dropping a new JSON file into a /data folder is all it takes to register content. */
const factionFiles = import.meta.glob('@data/factions/*.json', { eager: true, import: 'default' });
const shipFiles = import.meta.glob('@data/ships/*.json', { eager: true, import: 'default' });
const environmentFiles = import.meta.glob('@data/environments/*.json', { eager: true, import: 'default' });
const lightingFiles = import.meta.glob('@data/lighting/*.json', { eager: true, import: 'default' });

const labShotFiles = import.meta.glob('@data/lab/*.json', { eager: true, import: 'default' });

export class Registry<T extends { id: string }> {
  private readonly items = new Map<string, T>();

  constructor(
    readonly label: string,
    entries: readonly T[],
  ) {
    for (const entry of entries) {
      if (this.items.has(entry.id)) throw new Error(`Duplicate ${label} id "${entry.id}"`);
      this.items.set(entry.id, entry);
    }
  }

  get(id: string): T {
    const item = this.items.get(id);
    if (!item) throw new Error(`Unknown ${this.label} "${id}"`);
    return item;
  }

  all(): T[] {
    return [...this.items.values()];
  }
}

export function parseModules<S extends z.ZodType>(label: string, schema: S, modules: JsonModules): z.output<S>[] {
  return Object.entries(modules).flatMap(([path, raw]) => {
    const list: unknown[] = Array.isArray(raw) ? raw : [raw];
    return list.map((entry) => {
      const result = schema.safeParse(entry);
      if (!result.success) {
        throw new Error(`Invalid ${label} definition in ${path}:\n${z.prettifyError(result.error)}`);
      }
      return result.data;
    });
  });
}

export const factions: Registry<FactionDef> = new Registry(
  'faction',
  parseModules('faction', factionSchema, factionFiles),
);
export const ships: Registry<ShipDef> = new Registry('ship', parseModules('ship', shipSchema, shipFiles));
export const environments: Registry<EnvironmentDef> = new Registry(
  'environment',
  parseModules('environment', environmentSchema, environmentFiles),
);
export const lightingPresets: Registry<LightingDef> = new Registry(
  'lighting preset',
  parseModules('lighting preset', lightingSchema, lightingFiles),
);
export const labShots: Registry<LabShotDef> = new Registry(
  'lab shot',
  parseModules('lab shot', labShotSchema, labShotFiles),
);

for (const ship of ships.all()) factions.get(ship.faction);
