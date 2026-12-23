import { z } from 'zod';
import { create } from 'zustand';
import { bindingSets, difficulties, sectors } from '@/data/registry';
import { VOLUMES, type Volumes } from '@/data/sound';
import { DEFAULT_VOLUMES } from '@/game/audio/Mixer';
import { ACTIONS, bindingsSchema, type Action, type Bindings } from '@/data/schemas';

const KEY = 'voidfront.preferences';

const preferencesSchema = z.object({
  version: z.literal(4),
  bindings: bindingsSchema,
  /** 0.3..2.5 */
  sensitivity: z.number().min(0.3).max(2.5),
  invertPitch: z.boolean(),
  /** Roll back to the horizon whenever the pilot is not rolling. */
  autoLevel: z.boolean(),
  /** Let the mouse stick spring back to centre. */
  recentre: z.boolean(),
  view: z.enum(['chase', 'cockpit', 'cinema']),
  shake: z.number().min(0).max(1),
  supersample: z.boolean(),
  /** Best split times by sector id. */
  best: z.record(z.string(), z.array(z.number().nonnegative())),
  /** Fastest victories in seconds, by sector id then difficulty id. */
  clears: z.record(z.string(), z.record(z.string(), z.number().positive())),
  /** Instant action last chosen. */
  sector: z.string(),
  difficulty: z.string(),
  volumes: z.record(z.enum(VOLUMES), z.number().min(0).max(1)),
  /** Open missions with a fly-past. */
  cinematics: z.boolean(),
});
export type Preferences = z.infer<typeof preferencesSchema>;

const media = (query: string): boolean => typeof matchMedia === 'function' && matchMedia(query).matches;

export const defaultPreferences = (): Preferences => ({
  version: 4,
  bindings: structuredClone(bindingSets.get('default').bindings),
  sensitivity: 1,
  invertPitch: false,
  autoLevel: media('(pointer: coarse)'), // touch has no roll control
  recentre: false,
  view: 'chase',
  shake: media('(prefers-reduced-motion: reduce)') ? 0 : 1,
  supersample: false,
  best: {},
  clears: {},
  sector: 'ambush-belt',
  difficulty: 'normal',
  volumes: { ...DEFAULT_VOLUMES },
  cinematics: true,
});

/** Version 1 defaults that version 2 moved to make room for weapons. */
const V1_MOVED: Partial<Bindings> = {
  throttleUp: ['KeyW', 'Pad:b7'],
  throttleDown: ['KeyS', 'Pad:b6'],
  boost: ['ShiftLeft', 'Mouse2', 'Pad:b0'],
};

/** Before version 4 there were two volumes. How far each had been moved from its default carries over. */
function volumesFrom(old: Partial<Record<string, unknown>>): Volumes {
  const moved = (v: unknown, was: number): number => (typeof v === 'number' ? v / was : 1);
  const effects = moved(old.volume, 0.7);
  const music = moved(old.music, 0.5);
  return Object.fromEntries(
    VOLUMES.map((key) => [key, key === 'master' ? DEFAULT_VOLUMES.master : Math.min(1, DEFAULT_VOLUMES[key] * (key === 'music' ? music : effects))]),
  ) as Volumes;
}

/**
 * Bring stored preferences up to date. Controls the player chose are kept; ones they never
 * touched follow the new defaults; new actions get whichever of their defaults are still free.
 */
function migrate(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || !('version' in raw) || ![1, 2, 3].includes(raw.version as number)) return raw;
  const first = raw.version === 1;
  const fallback = defaultPreferences();
  const old = ('bindings' in raw ? raw.bindings : {}) as Partial<Bindings>;
  const untouched = (a: Action) => first && V1_MOVED[a] !== undefined && JSON.stringify(old[a]) === JSON.stringify(V1_MOVED[a]);
  const chosen = ACTIONS.filter((a) => Array.isArray(old[a]) && !untouched(a));
  const taken = new Set(chosen.flatMap((a) => old[a]!));
  const bindings = Object.fromEntries(
    ACTIONS.map((a) => [a, chosen.includes(a) ? old[a] : fallback.bindings[a].filter((code) => !taken.has(code))]),
  );
  return { ...fallback, ...raw, version: 4, bindings, volumes: volumesFrom({ ...raw }) };
}

/** Anything unreadable falls back to defaults: a bad preference must never stop the game. */
export function parsePreferences(text: string | null): Preferences {
  const fallback = defaultPreferences();
  if (!text) return fallback;
  try {
    const parsed = preferencesSchema.safeParse(migrate(JSON.parse(text)));
    if (!parsed.success) return fallback;
    const prefs = parsed.data;
    // Content can be renamed or removed between versions
    if (!sectors.has(prefs.sector)) prefs.sector = fallback.sector;
    if (!difficulties.has(prefs.difficulty)) prefs.difficulty = fallback.difficulty;
    return prefs;
  } catch {
    return fallback;
  }
}

/** Give `code` to `action`, taking it from whatever had it. Codes of the same device are replaced. */
export function rebind(bindings: Preferences['bindings'], action: Action, code: string): Preferences['bindings'] {
  const pad = (c: string) => c.startsWith('Pad:');
  const next = Object.fromEntries(
    Object.entries(bindings).map(([key, codes]) => [key, codes.filter((c) => c !== code)]),
  ) as Preferences['bindings'];
  next[action] = [...next[action].filter((c) => pad(c) !== pad(code)), code].sort((a, b) => Number(pad(a)) - Number(pad(b)));
  return next;
}

const read = (): string | null => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // storage can be blocked, for example in a private or embedded page
  }
};

interface PreferencesState {
  prefs: Preferences;
  set(patch: Partial<Preferences>): void;
}

export const usePreferences = create<PreferencesState>((set) => ({
  prefs: parsePreferences(read()),
  set: (patch) => set((s) => ({ prefs: { ...s.prefs, ...patch } })),
}));

usePreferences.subscribe(({ prefs }) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Same as above: play on without remembering
  }
});
