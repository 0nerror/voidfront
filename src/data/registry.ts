import { z } from 'zod';
import {
  bindingSetSchema,
  difficultySchema,
  doctrineSchema,
  environmentSchema,
  factionSchema,
  labShotSchema,
  lightingSchema,
  sectorSchema,
  shipSchema,
  soundSetSchema,
  weaponSchema,
  type EnvironmentDef,
  type FactionDef,
  type LabShotDef,
  type LightingDef,
  type SectorDef,
  type ShipDef,
  themeSchema,
} from './schemas';
import { economySchema, moduleSchema } from './economy';
import { campaignSchema, characterSchema, endingSchema, loreSchema, missionSchema } from './story';

type JsonModules = Record<string, unknown>;

/** Dropping a new JSON file into a /data folder is all it takes to register content. */
const factionFiles = import.meta.glob('@data/factions/*.json', { eager: true, import: 'default' });
const shipFiles = import.meta.glob('@data/ships/*.json', { eager: true, import: 'default' });
const environmentFiles = import.meta.glob('@data/environments/*.json', { eager: true, import: 'default' });
const lightingFiles = import.meta.glob('@data/lighting/*.json', { eager: true, import: 'default' });

const labShotFiles = import.meta.glob('@data/lab/*.json', { eager: true, import: 'default' });
const sectorFiles = import.meta.glob('@data/sectors/*.json', { eager: true, import: 'default' });
const weaponFiles = import.meta.glob('@data/weapons/*.json', { eager: true, import: 'default' });
const doctrineFiles = import.meta.glob('@data/ai/*.json', { eager: true, import: 'default' });
const difficultyFiles = import.meta.glob('@data/difficulty/*.json', { eager: true, import: 'default' });
const soundFiles = import.meta.glob('@data/audio/*.json', { eager: true, import: 'default' });
const characterFiles = import.meta.glob('@data/characters/*.json', { eager: true, import: 'default' });
const missionFiles = import.meta.glob('@data/missions/**/*.json', { eager: true, import: 'default' });
const campaignFiles = import.meta.glob('@data/campaigns/*.json', { eager: true, import: 'default' });
const endingFiles = import.meta.glob('@data/endings/*.json', { eager: true, import: 'default' });
const loreFiles = import.meta.glob('@data/lore/*.json', { eager: true, import: 'default' });
const moduleFiles = import.meta.glob('@data/modules/*.json', { eager: true, import: 'default' });
const economyFiles = import.meta.glob('@data/economy/*.json', { eager: true, import: 'default' });
const themeFiles = import.meta.glob('@data/music/*.json', { eager: true, import: 'default' });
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

  has(id: string): boolean {
    return this.items.has(id);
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
export const weapons = new Registry('weapon', parseModules('weapon', weaponSchema, weaponFiles));
export const doctrines = new Registry('doctrine', parseModules('doctrine', doctrineSchema, doctrineFiles));
export const difficulties = new Registry('difficulty', parseModules('difficulty', difficultySchema, difficultyFiles));
export const soundSets = new Registry('sound set', parseModules('sound set', soundSetSchema, soundFiles));
export const themes = new Registry('music theme', parseModules('music theme', themeSchema, themeFiles));
export const characters = new Registry('character', parseModules('character', characterSchema, characterFiles));
export const missions = new Registry('mission', parseModules('mission', missionSchema, missionFiles));
export const campaigns = new Registry('campaign', parseModules('campaign', campaignSchema, campaignFiles));
export const endings = new Registry('ending', parseModules('ending', endingSchema, endingFiles));
export const lore = new Registry('database entry', parseModules('database entry', loreSchema, loreFiles));
export const modules = new Registry('module', parseModules('module', moduleSchema, moduleFiles));
export const economies = new Registry('economy', parseModules('economy', economySchema, economyFiles));

// Cross-references are checked at boot, for the same reason shapes are.
for (const ship of ships.all()) {
  factions.get(ship.faction);
  for (const [slot, kind] of [['primary', 'gun'], ['secondary', 'missile']] as const) {
    for (const mount of ship.weapons?.[slot] ?? []) {
      if (weapons.get(mount.weapon).kind !== kind) throw new Error(`Ship "${ship.id}" mounts "${mount.weapon}" as ${slot}, which needs a ${kind}`);
    }
  }
}
for (const sector of sectors.all()) {
  environments.get(sector.environment);
  lightingPresets.get(sector.lighting);
  for (const placed of sector.ships) ships.get(placed.ship);
  for (const group of sector.encounter?.waves.flatMap((w) => w.groups) ?? []) {
    ships.get(group.ship);
    doctrines.get(group.doctrine);
  }
  for (const gate of sector.course?.gates ?? []) {
    if (gate.anchor && !sector.ships.some((s) => s.id === gate.anchor)) {
      throw new Error(`Sector "${sector.id}" anchors a gate to unknown ship "${gate.anchor}"`);
    }
  }
}
for (const weapon of weapons.all()) {
  if (!soundSets.get('default').sounds[weapon.sound]) throw new Error(`Weapon "${weapon.id}" uses unknown sound "${weapon.sound}"`);
}
