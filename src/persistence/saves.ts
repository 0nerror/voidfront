import { z } from 'zod';
import { campaigns, characters, difficulties, missions, modules, ships, weapons } from '@/data/registry';
import { careerSchema, emptyProfile, profileSchema, type Career, type Profile } from '@/game/career/career';
import { stockLoadout } from '@/game/career/fitting';
import type { Vault } from './db';

export const SAVE_VERSION = 1;

const saveSchema = z.object({
  version: z.literal(SAVE_VERSION),
  key: z.string(),
  kind: z.enum(['auto', 'manual']),
  savedAt: z.number(),
  career: careerSchema,
});
export type Save = z.infer<typeof saveSchema>;

/**
 * Each entry turns a save of its version into the next. To change the format: raise
 * SAVE_VERSION, change the schema, and append the step that brings old saves along.
 */
export type Migration = (old: Record<string, unknown>) => Record<string, unknown>;
const MIGRATIONS: Record<number, Migration> = {};

/** Bring a stored save up to date. Returns null if it is damaged or from a later version. */
export function readSave(raw: unknown, migrations: Record<number, Migration> = MIGRATIONS, current: number = SAVE_VERSION): Save | null {
  if (typeof raw !== 'object' || raw === null) return null;
  let data = raw as Record<string, unknown>;
  while (typeof data.version === 'number' && data.version < current) {
    const step = migrations[data.version];
    if (!step) return null;
    data = { ...step(data), version: data.version + 1 };
  }
  const parsed = saveSchema.safeParse(data);
  return parsed.success ? repair(parsed.data) : null;
}

/** Content can be renamed or withdrawn between releases. Drop what no longer exists; keep the pilot. */
function repair(save: Save): Save | null {
  const { career } = save;
  if (!campaigns.has(career.campaign)) return null;
  if (!difficulties.has(career.difficulty)) career.difficulty = 'normal';
  const known = <T>(record: Record<string, T>, has: (id: string) => boolean) => Object.fromEntries(Object.entries(record).filter(([id]) => has(id)));
  career.ships = career.ships.filter((s) => ships.has(s.ship));
  for (const s of career.ships) {
    const stock = stockLoadout(ships.get(s.ship));
    for (const kind of ['primary', 'secondary'] as const) s.loadout[kind] = stock[kind].map((w, i) => (weapons.has(s.loadout[kind][i] ?? '') ? s.loadout[kind][i]! : w));
    s.loadout.modules = Object.fromEntries(Object.entries(s.loadout.modules).filter(([, id]) => id && modules.has(id)));
  }
  if (career.ships.length === 0) {
    const { ship } = campaigns.get(career.campaign);
    career.ships = [{ id: 1, ship, loadout: stockLoadout(ships.get(ship)) }];
  }
  if (!career.ships.some((s) => s.id === career.active)) career.active = career.ships[0]!.id;
  career.store.weapons = known(career.store.weapons, (id) => weapons.has(id));
  career.store.modules = known(career.store.modules, (id) => modules.has(id));
  career.people = known(career.people, (id) => characters.has(id));
  career.won = known(career.won, (id) => missions.has(id));
  if (career.undecided && !(missions.has(career.undecided) && missions.get(career.undecided).choice)) career.undecided = null;
  return save;
}

export const autoKey = (campaign: string): string => `auto:${campaign}`;

/** Every readable save, newest first. */
export async function listSaves(vault: Vault): Promise<Save[]> {
  const raw = await vault.all('saves');
  return raw.map((r) => readSave(r)).filter((s) => s !== null).sort((a, b) => b.savedAt - a.savedAt);
}

/** Overwrites the campaign's own slot. */
export const autosave = (vault: Vault, career: Career): Promise<void> => write(vault, autoKey(career.campaign), 'auto', career);

/** Keeps a separate copy. */
export const saveCopy = (vault: Vault, career: Career): Promise<void> => write(vault, `manual:${Date.now().toString(36)}`, 'manual', career);

const write = (vault: Vault, key: string, kind: Save['kind'], career: Career): Promise<void> =>
  vault.put('saves', key, { version: SAVE_VERSION, key, kind, savedAt: Date.now(), career } satisfies Save);

export async function loadProfile(vault: Vault): Promise<Profile> {
  const parsed = profileSchema.safeParse(await vault.get('profile', 'pilot'));
  return parsed.success ? parsed.data : emptyProfile();
}

export const saveProfile = (vault: Vault, profile: Profile): Promise<void> => vault.put('profile', 'pilot', profile);
