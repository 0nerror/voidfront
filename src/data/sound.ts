import { z } from 'zod';
import bankJson from '@data/audio/bank.json';
import cuesJson from '@data/audio/cues.json';
import enginesJson from '@data/audio/engines.json';
import loopsJson from '@data/audio/loops.json';
import mixJson from '@data/audio/mix.json';
import placesJson from '@data/audio/places.json';
import instrumentsJson from '@data/music/instruments.json';
import scoreJson from '@data/music/score.json';
import themesJson from '@data/music/themes.json';
import cockpitJson from '@data/radio/cockpit.json';
import enemiesJson from '@data/radio/enemies.json';
import takesJson from '@data/radio/takes.json';

/**
 * Everything that describes sound. Files made by tools/audio (bank, loops, instruments, takes) say
 * where each recording is; the rest are written by hand and say how it is used.
 */

export const BUSES = ['music', 'engines', 'weapons', 'explosions', 'environment', 'comms', 'interface'] as const;
export type Bus = (typeof BUSES)[number];
/** Volume settings: the master, and one for each bus. */
export const VOLUMES = ['master', ...BUSES] as const;
export type Volumes = Record<(typeof VOLUMES)[number], number>;

const seconds = z.number().nonnegative();
const gain = z.number().min(0).max(2);

/** When the file first reaches a tenth of its peak: the ruler for decoders that shift it. */
const onset = seconds;
const bankSchema = z.record(z.string(), z.object({ onset, /** [start, length] of each take. */ takes: z.array(z.tuple([seconds, seconds])).min(1) }));
const loopsSchema = z.record(z.string(), z.object({ onset, start: seconds, /** Length of the seamless part. */ loop: z.number().positive() }));

export const instrumentSchema = z.object({
  onset,
  pan: z.number().min(-1).max(1),
  /** Sustains for as long as it is wanted. */
  held: z.boolean(),
  /** [start, length, MIDI note, loop start, loop length]. Drums have no note, short sounds no loop. */
  zones: z.array(z.array(z.number()).min(2).max(5)).min(1),
});
export type InstrumentDef = z.infer<typeof instrumentSchema>;

export const cueSchema = z.object({
  bus: z.enum(BUSES),
  gain,
  /** Metres at which it has lost half its level. */
  reach: z.number().positive(),
  /** Least seconds between two of these from the same side, so bursts do not smear. */
  spacing: z.number().nonnegative(),
  /** Random pitch, as a fraction either way. */
  jitter: z.number().min(0).max(0.3),
  /** Higher survives when the mix is full. */
  priority: z.number().int().min(0),
  /** What it pushes the rest of the mix down by. */
  duck: z.string().optional(),
});
export type CueDef = z.infer<typeof cueSchema>;

const LAYERS = ['rumble', 'drive', 'whine', 'burn'] as const;
export type EngineLayer = (typeof LAYERS)[number];
const layerGains = z.partialRecord(z.enum(LAYERS), gain);
const tweakSchema = z.object({
  pitch: z.number().positive(),
  /** Multiplies the time the engine takes to answer the throttle. */
  spool: z.number().positive(),
  gain: layerGains,
  /** Further loops, by gain. */
  extra: z.record(z.string(), gain).default({}),
});
export const enginesSchema = z.object({
  factions: z.record(
    z.string(),
    z.object({
      rumble: z.string(), drive: z.string(), whine: z.string(), burn: z.string(),
      /** Playback rate at idle and at full thrust. */
      pitch: z.tuple([z.number().positive(), z.number().positive()]),
      gain: z.record(z.enum(LAYERS), gain),
      spool: z.number().positive(),
      /** How much the pitch wanders on its own. */
      unsteady: z.number().min(0).max(0.1),
    }),
  ),
  classes: z.record(z.string(), tweakSchema),
  drives: z.record(z.string(), tweakSchema),
});
export type EngineProfile = z.infer<typeof enginesSchema>['factions'][string];

const perBus = z.partialRecord(z.enum(BUSES), z.number().nonnegative());
export const mixSchema = z.object({
  buses: z.record(z.enum(BUSES), z.object({ trim: z.number().positive(), voices: z.number().int().positive() })),
  /** Decibels each kind of event takes off other buses. */
  ducks: z.record(z.string(), z.object({ attack: z.number().positive(), release: z.number().positive(), depth: perBus })),
  /** What the canopy does to everything outside it. */
  canopy: z.record(z.enum(['cockpit', 'open']), z.object({ cutoff: z.number().positive(), low: z.number() })),
});

const placeSchema = z.object({ loop: z.string(), gain });

// -------------------------------------------------------------------- music

const noteList = z.array(z.tuple([/** Scale step from the tonic; null rests. */ z.number().int().nullable(), /** Beats. */ z.number().positive()]));
const player = z.object({ instrument: z.string(), /** Notes are put in the octave nearest this. */ centre: z.number(), gain });
export const themeSchema = z.object({
  id: z.string().min(1),
  bpm: z.number().min(50).max(160),
  /** MIDI note of the tonic. */
  root: z.number().int().min(30).max(64),
  /** The same tune in its peaceful and its warlike scale. */
  light: z.array(z.number().int().min(0).max(11)).length(7),
  dark: z.array(z.number().int().min(0).max(11)).length(7),
  phrases: z.array(z.object({ melody: noteList, /** Scale step of each bar's chord. */ chords: z.array(z.number().int()).length(8) })).min(2),
  /** Chords to fight over when no tune is playing. */
  battle: z.array(z.array(z.number().int()).length(8)).min(2),
  /** Who plays each part of the score. */
  roles: z.record(z.string(), z.array(player).min(1)),
  /** Sixteen steps of a bar: which chord note sounds, `x` for all of them. */
  riffs: z.record(z.string(), z.string().length(16)),
  /** Bars of sixteen steps for each drum: `X` loud, `x` normal, `o` soft. */
  grooves: z.record(z.string(), z.record(z.string(), z.array(z.string().length(16)).min(1))),
});
export type ThemeDef = z.infer<typeof themeSchema>;

export const PLAYS = ['melody', 'fragment', 'sequence', 'pad', 'hold', 'pulse', 'riff', 'stabs', 'shimmer', 'drums'] as const;
const partSchema = z.object({
  /** A role of the theme, or for drums a groove. */
  role: z.string(),
  play: z.enum(PLAYS),
  /** Joins in when the action is at least this fierce, 0..1. */
  min: z.number().min(0).max(1),
  gain,
  riff: z.string().optional(),
});
export type PartDef = z.infer<typeof partSchema>;
export const MOODS = ['menu', 'hangar', 'briefing', 'explore', 'patrol', 'combat', 'major', 'critical', 'victory', 'defeat', 'aftermath'] as const;
export type Mood = (typeof MOODS)[number];
export const scoreSchema = z.object({
  id: z.enum(MOODS),
  scale: z.enum(['light', 'dark']),
  /** Multiplies the theme's own pace. */
  tempo: z.number().min(0.4).max(1.6),
  gain,
  /** Played through once, then `next`. */
  once: z.boolean().default(false),
  next: z.enum(MOODS).optional(),
  /** Eight bars each, never the same one twice running. */
  sections: z.array(z.object({ phrase: z.number().int().nullable(), chords: z.literal('battle').optional(), parts: z.array(partSchema).min(1) })).min(1),
});
export type ScoreDef = z.infer<typeof scoreSchema>;
export type SectionDef = ScoreDef['sections'][number];

// -------------------------------------------------------------------- radio

const spoken = z.array(z.string().min(1)).min(1);
export const COCKPIT_LINES = ['missile', 'shields', 'restored', 'hull', 'engine', 'boundary', 'collision', 'rearmed'] as const;
export type CockpitLine = (typeof COCKPIT_LINES)[number];
const cockpitSchema = z.array(z.object({ id: z.string(), lines: z.record(z.enum(COCKPIT_LINES), z.string().min(1)) }));
const enemySchema = z.array(z.object({ id: z.string(), callsign: z.string().min(1), attack: spoken, hurt: spoken, lost: spoken, kill: spoken }));
export type EnemyVoice = z.infer<typeof enemySchema>[number];
/** By file: who says what, where it starts and how long it lasts. */
const takesSchema = z.record(z.string(), z.array(z.tuple([z.string(), z.string(), seconds, seconds])));

export interface Take {
  file: string;
  start: number;
  seconds: number;
}

function parse<S extends z.ZodType>(label: string, schema: S, raw: unknown): z.output<S> {
  const result = schema.safeParse(raw);
  if (!result.success) throw new Error(`Invalid ${label}:\n${z.prettifyError(result.error)}`);
  return result.data;
}

const byId = <T extends { id: string }>(list: readonly T[]): Map<string, T> => new Map(list.map((x) => [x.id, x]));

export const bank = parse('sound bank', bankSchema, bankJson);
export const loops = parse('loop bank', loopsSchema, loopsJson);
export const instruments = parse('instruments', z.record(z.string(), instrumentSchema), instrumentsJson);
export const cues = parse('cues', z.record(z.string(), cueSchema), cuesJson);
export const engineSounds = parse('engine sounds', enginesSchema, enginesJson);
export const mix = parse('mix', mixSchema, mixJson);
export const places = parse('places', z.record(z.string(), placeSchema), placesJson);
export const themes = byId(parse('themes', z.array(themeSchema), themesJson));
export const scores = byId(parse('score', z.array(scoreSchema), scoreJson)) as Map<Mood, ScoreDef>;
export const cockpitVoices = byId(parse('cockpit voices', cockpitSchema, cockpitJson));
export const enemyVoices = byId(parse('enemy voices', enemySchema, enemiesJson));

const takeIndex = new Map<string, Take>();
for (const [file, lines] of Object.entries(parse('takes', takesSchema, takesJson))) {
  for (const [who, text, start, length] of lines) takeIndex.set(`${who}|${text}`, { file, start, seconds: length });
}

/** The recording of a line, if there is one. */
export const takeOf = (who: string, text: string): Take | null => takeIndex.get(`${who}|${text}`) ?? null;

/** Files of speech that exist. */
export const voiceFiles: ReadonlySet<string> = new Set(Object.keys(takesJson));
