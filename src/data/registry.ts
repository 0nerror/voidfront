import { z } from 'zod';
import {
  bindingSetSchema,
  environmentSchema,
  factionSchema,
  labShotSchema,
  lightingSchema,
  sectorSchema,
  shipSchema,
  type EnvironmentDef,
  type FactionDef,
  type LabShotDef,
  type LightingDef,
  type SectorDef,
  type ShipDef,
} from './schemas';

type JsonModules = Record<string, unknown>;

/** Dropping a new JSON file into a /data folder is all it takes to register content. */
const factionFiles = import.meta.glob('@data/factions/*.json', { eager: true, import: 'default' });
const shipFiles = import.meta.glob('@data/ships/*.json', { eager: true, import: 'default' });
const environmentFiles = import.meta.glob('@data/environments/*.json', { eager: true, import: 'default' });
const lightingFiles = import.meta.glob('@data/lighting/*.json', { eager: true, import: 'default' });

const labShotFiles = import.meta.glob('@data/lab/*.json', { eager: true, import: 'default' });
const sectorFiles = import.meta.glob('@data/sectors/*.json', { eager: true, import: 'default' });
const bindingFiles = import.meta.glob('@data/input/*.json', { eager: true, import: 'default' });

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
export const sectors: Registry<SectorDef> = new Registry('sector', parseModules('sector', sectorSchema, sectorFiles));
export const bindingSets = new Registry('binding set', parseModules('binding set', bindingSetSchema, bindingFiles));

// Cross-references are checked at boot, for the same reason shapes are.
for (const ship of ships.all()) factions.get(ship.faction);
for (const sector of sectors.all()) {
  environments.get(sector.environment);
  lightingPresets.get(sector.lighting);
  for (const placed of sector.ships) ships.get(placed.ship);
  for (const gate of sector.course.gates) {
    if (gate.anchor && !sector.ships.some((s) => s.id === gate.anchor)) {
      throw new Error(`Sector "${sector.id}" anchors a gate to unknown ship "${gate.anchor}"`);
    }
  }
}
