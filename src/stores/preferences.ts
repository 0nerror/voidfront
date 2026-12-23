import { z } from 'zod';
import { create } from 'zustand';
import { bindingSets } from '@/data/registry';
import { bindingsSchema, type Action } from '@/data/schemas';

const KEY = 'voidfront.preferences';

const preferencesSchema = z.object({
  version: z.literal(1),
  bindings: bindingsSchema,
  /** 0.3..2.5 */
  sensitivity: z.number().min(0.3).max(2.5),
  invertPitch: z.boolean(),
  /** Roll back to the horizon whenever the pilot is not rolling. */
  autoLevel: z.boolean(),
  /** Let the mouse stick spring back to centre. */
  recentre: z.boolean(),
  view: z.enum(['chase', 'cockpit']),
  shake: z.number().min(0).max(1),
  supersample: z.boolean(),
  /** Best split times by sector id. */
  best: z.record(z.string(), z.array(z.number().nonnegative())),
});
export type Preferences = z.infer<typeof preferencesSchema>;

const media = (query: string): boolean => typeof matchMedia === 'function' && matchMedia(query).matches;

export const defaultPreferences = (): Preferences => ({
  version: 1,
  bindings: structuredClone(bindingSets.get('default').bindings),
  sensitivity: 1,
  invertPitch: false,
  autoLevel: media('(pointer: coarse)'), // touch has no roll control
  recentre: false,
  view: 'chase',
  shake: media('(prefers-reduced-motion: reduce)') ? 0 : 1,
  supersample: false,
  best: {},
});

/** Anything unreadable falls back to defaults: a bad preference must never stop the game. */
export function parsePreferences(text: string | null): Preferences {
  const fallback = defaultPreferences();
  if (!text) return fallback;
  try {
    const parsed = preferencesSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : fallback;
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
