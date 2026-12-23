import type { PartDef, ScoreDef, SectionDef, ThemeDef } from '@/data/sound';
import type { Random } from '../../core/random';

export interface Note {
  instrument: string;
  /** Beats from the start of the bar, and how long it is held. */
  at: number;
  beats: number;
  /** Null for drums. */
  midi: number | null;
  /** 0..1 and a little over. */
  velocity: number;
}

export const BARS = 8;
const BEATS = 4;
const STEP = BEATS / 16;
/** Nothing sparkles above this note. */
const SHRILL = 98;

/** Ways of playing a tune again without playing it the same. */
export const VARIATIONS = ['plain', 'ornament', 'push', 'answer'] as const;
export type Variation = (typeof VARIATIONS)[number];

/** What one section is being played from. */
export interface Performance {
  theme: ThemeDef;
  /** Whose tune it is. In a fight that may be the enemy's, on the player's instruments. */
  tune: ThemeDef;
  score: ScoreDef;
  section: SectionDef;
  /** The chords under it, one for each bar. */
  chords: readonly number[];
  variation: Variation;
  rng: Random;
}

type Melody = ReadonlyArray<readonly [number | null, number]>;

/** Which chords a section uses. */
export function chordsFor(theme: ThemeDef, tune: ThemeDef, section: SectionDef, rng: Random): readonly number[] {
  if (section.chords === 'battle' || section.phrase === null) return rng.pick(theme.battle);
  return tune.phrases[section.phrase % tune.phrases.length]!.chords;
}

/** One bar of the score, for this much `fury` (0..1). */
export function writeBar(p: Performance, bar: number, fury: number): Note[] {
  const notes: Note[] = [];
  for (const part of p.section.parts) if (fury >= part.min) writePart(p, part, bar, fury, notes);
  return notes;
}

function writePart(p: Performance, part: PartDef, bar: number, fury: number, notes: Note[]): void {
  const { theme, score, rng } = p;
  const scale = theme[score.scale];
  const chord = p.chords[bar % BARS]!;
  const level = part.gain * score.gain;
  if (part.play === 'drums') {
    drums(theme.grooves[part.role]!, bar, fury, level, rng, notes);
    return;
  }
  const players = theme.roles[part.role]!;
  const pitch = (step: number): number => theme.root + 12 * Math.floor(step / 7) + scale[((step % 7) + 7) % 7]!;
  const tone = (i: number): number => chord + 2 * (i % 3) + 7 * Math.floor(i / 3);
  const near = (midi: number, centre: number): number => midi + 12 * Math.round((centre - midi) / 12);
  const riff = theme.riffs[part.riff ?? 'mid']!;
  switch (part.play) {
    case 'melody':
    case 'fragment':
    case 'sequence': {
      const line = tuneBar(p, part.play, bar);
      const middle = theme.root + 5;
      for (const [i, player] of players.entries()) {
        const lift = 12 * Math.round((player.centre - middle) / 12);
        // The answer: the second player has the back half of each pair of bars to itself
        if (p.variation === 'answer' && players.length > 1 && (bar % 4 < 2) !== (i % 2 === 0)) continue;
        for (const { step, at, beats } of line) {
          notes.push({ instrument: player.instrument, at, beats, midi: pitch(step) + lift, velocity: level * player.gain * (at === 0 ? 1.05 : 0.95) * (0.95 + rng.next() * 0.1) });
        }
      }
      break;
    }
    case 'pad':
      for (const [i, player] of players.entries()) {
        for (const t of [i, i + 1]) {
          notes.push({ instrument: player.instrument, at: 0, beats: BEATS, midi: near(pitch(tone(t % 3)), player.centre + (t === i ? 0 : 4)), velocity: level * player.gain * 0.72 });
        }
      }
      break;
    case 'hold':
      for (const player of players) notes.push({ instrument: player.instrument, at: 0, beats: BEATS, midi: near(pitch(part.role === 'drone' ? 0 : chord), player.centre), velocity: level * player.gain });
      break;
    case 'pulse':
    case 'riff':
      for (let s = 0; s < 16; s++) {
        const c = riff[s]!;
        if (c === '.') continue;
        const strong = s % 4 === 0;
        const t = part.play === 'pulse' ? 0 : Number(c);
        for (const player of players) {
          const at = s * STEP;
          notes.push({
            instrument: player.instrument, at, beats: part.play === 'pulse' ? 0.6 : 0.4, midi: near(pitch(tone(t % 3)), player.centre) + (t >= 3 ? 12 : 0),
            velocity: level * player.gain * (strong ? 1 : 0.74) * (0.92 + rng.next() * 0.16),
          });
        }
      }
      break;
    case 'stabs':
      for (let s = 0; s < 16; s++) {
        const c = riff[s]!;
        if (c === '.') continue;
        for (const [i, player] of players.entries()) {
          for (const t of [i, i + 2]) {
            notes.push({ instrument: player.instrument, at: s * STEP, beats: 0.7, midi: near(pitch(tone(t % 3)), player.centre + (t === i ? 0 : 5)), velocity: level * player.gain * (c === 'X' ? 1 : 0.75) });
          }
        }
      }
      break;
    case 'shimmer': {
      const count = rng.int(1, 3);
      for (let k = 0; k < count; k++) {
        const player = rng.pick(players);
        const step = tone(rng.int(0, 2)) + (rng.next() < 0.18 ? 1 : 0);
        const at = rng.int(0, 7) / 2;
        const midi = near(pitch(step), player.centre);
        notes.push({ instrument: player.instrument, at, beats: BEATS - at, midi: midi + (midi < SHRILL - 12 && rng.next() < 0.25 ? 12 : 0), velocity: level * player.gain * (0.6 + rng.next() * 0.4) });
      }
      break;
    }
  }
}

interface Step {
  step: number;
  at: number;
  beats: number;
}

function tuneBar(p: Performance, play: 'melody' | 'fragment' | 'sequence', bar: number): Step[] {
  const phrase = p.tune.phrases[(p.section.phrase ?? 0) % p.tune.phrases.length]!;
  if (play === 'fragment' && bar % 4 > 1) return [];
  if (play === 'sequence') {
    // The opening of the tune, climbing with the harmony, and twice as fast every other bar
    const head = slice(phrase.melody, 0);
    const from = head[0]?.step ?? 0;
    const shift = p.chords[bar % BARS]! - from;
    if (bar % 2 === 0) return head.map((n) => ({ ...n, step: n.step + shift }));
    return [0, 2].flatMap((late) => head.map((n) => ({ step: n.step + shift + (late ? 1 : 0), at: late + n.at / 2, beats: n.beats / 2 })));
  }
  const line = slice(phrase.melody, bar);
  if (p.variation === 'ornament') return line.flatMap(ornament);
  if (p.variation === 'push') return line.map((n) => (n.at >= 1 && n.beats >= 1 ? { ...n, at: n.at - 0.5, beats: n.beats + 0.5 } : n));
  return line;
}

/** A long note turns through the one above it. */
function ornament(n: Step): Step[] {
  if (n.beats < 2) return [n];
  return [
    { step: n.step, at: n.at, beats: n.beats - 1 },
    { step: n.step + 1, at: n.at + n.beats - 1, beats: 0.5 },
    { step: n.step, at: n.at + n.beats - 0.5, beats: 0.5 },
  ];
}

/** The notes that begin in one bar of a tune. */
export function slice(melody: Melody, bar: number): Step[] {
  const out: Step[] = [];
  const from = bar * BEATS;
  let at = 0;
  for (const [step, beats] of melody) {
    if (step !== null && at >= from && at < from + BEATS) out.push({ step, at: at - from, beats });
    at += beats;
  }
  return out;
}

const HIT: Record<string, number> = { X: 1, x: 0.72, o: 0.4 };

function drums(groove: Record<string, string[]>, bar: number, fury: number, level: number, rng: Random, notes: Note[]): void {
  const kit = Object.entries(groove);
  for (const [i, [instrument, bars]] of kit.entries()) {
    if (i > 1 && fury < (i - 1) * 0.11) continue;
    const steps = bars[bar % bars.length]!;
    for (let s = 0; s < 16; s++) {
      const hit = HIT[steps[s]!];
      if (hit === undefined) continue;
      notes.push({ instrument, at: s * STEP, beats: 1, midi: null, velocity: level * hit * (0.9 + rng.next() * 0.2) });
    }
  }
  // The last bar of a section leans into the next
  const lead = kit[0];
  if (bar % BARS !== BARS - 1 || !lead || kit.length < 3) return;
  for (let s = 10; s < 16; s++) if (rng.next() < 0.45 + fury * 0.4) notes.push({ instrument: lead[0], at: s * STEP, beats: 1, midi: null, velocity: level * (0.35 + (s - 10) * 0.1) });
}

/** Every instrument a theme can call on, whatever the mood. */
export function orchestra(theme: ThemeDef): Set<string> {
  const all = new Set(['cymbal', 'swell', 'timpani', 'gong', 'bass-drum']);
  for (const players of Object.values(theme.roles)) for (const p of players) all.add(p.instrument);
  for (const groove of Object.values(theme.grooves)) for (const instrument of Object.keys(groove)) all.add(instrument);
  return all;
}
