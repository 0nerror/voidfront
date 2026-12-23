import { scores, themes, type Mood, type ScoreDef, type SectionDef, type ThemeDef } from '@/data/sound';
import type { Disposable } from '../../core/Disposer';
import { clamp } from '../../core/math';
import { Random } from '../../core/random';
import type { Mixer } from '../Mixer';
import type { SampleBank } from '../SampleBank';
import { BARS, chordsFor, orchestra, VARIATIONS, writeBar, type Note, type Performance } from './compose';
import { Sampler } from './Sampler';

/** Seconds of music handed to the audio thread ahead of time. */
const AHEAD = 0.28;
/** Moods that cannot wait for the end of the bar. */
const URGENT: ReadonlySet<Mood> = new Set(['combat', 'major', 'critical', 'victory', 'defeat']);
const FIGHTS: ReadonlySet<Mood> = new Set(['combat', 'major', 'critical']);
/** How often a fight borrows the enemy's tune. */
const BORROW = 0.35;

interface Queued extends Note {
  time: number;
  seconds: number;
}

/**
 * Conducts. The score in data/music is written in moods, each with several eight-bar sections, and
 * themes, each with its own tunes, harmony, orchestra and drums. A section is never followed by
 * itself, tunes come back varied, and a change of mood lands on the beat, so what happens in the
 * fight changes the music without the music ever seeming to stop.
 */
export class MusicDirector implements Disposable {
  private readonly sampler: Sampler;
  private readonly rng = new Random(20260 + Math.floor(Math.random() * 9999));
  private theme: ThemeDef = themes.get('gate')!;
  private score: ScoreDef = scores.get('menu')!;
  private performance: Performance | null = null;
  private section: SectionDef | null = null;
  private sectionsPlayed = 0;
  private bar = 0;
  /** When the next bar begins, on the context's clock. */
  private next = 0;
  private barStarted = 0;
  private queue: Queued[] = [];
  private fierce = 0;
  private running = false;
  private rivalTheme: ThemeDef | null = null;
  /** The fanfare that has just finished. */
  private after: Mood | null = null;
  /** Everything played, for tests: mood and section of each bar. */
  readonly log: Array<{ mood: Mood; theme: string; section: number; bar: number; variation: string }> = [];

  constructor(private readonly mixer: Mixer, private readonly bank: SampleBank) {
    this.sampler = new Sampler(mixer, bank);
  }

  get mood(): Mood {
    return this.score.id;
  }

  set mood(mood: Mood) {
    if (mood === this.score.id) return;
    // A fanfare that has moved on by itself should not start again
    if (this.score.id === 'aftermath' && (mood === 'victory' || mood === 'defeat') && this.after === mood) return;
    const before = this.score.id;
    this.after = null;
    this.score = scores.get(mood)!;
    this.turn(URGENT.has(mood), (FIGHTS.has(mood) && !FIGHTS.has(before)) || mood === 'victory');
  }

  get playing(): string {
    return this.theme.id;
  }

  get voices(): number {
    return this.sampler.voices;
  }

  get secondsPerBeat(): number {
    return 60 / (this.theme.bpm * this.score.tempo);
  }

  /** How hard the fight is, 0..1. More of the orchestra joins in as it rises. */
  set fury(v: number) {
    this.fierce = clamp(v, 0, 1);
  }

  /** Whose music it is: a faction, or `gate`. */
  set host(id: string) {
    const theme = themes.get(id) ?? themes.get('gate')!;
    if (theme === this.theme && this.running) return;
    this.theme = theme;
    void this.gather();
    this.turn(false);
  }

  /** Whose tune may break in during a fight. */
  set rival(id: string | null) {
    this.rivalTheme = id ? (themes.get(id) ?? null) : null;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.gather();
    this.next = this.mixer.now + 0.15;
  }

  /** Every frame, whether or not the game is paused. */
  update(): void {
    if (!this.running) return;
    const { now } = this.mixer;
    // After a tab has slept, pick up from here rather than playing everything that was missed
    if (this.next < now - 0.5) {
      this.next = now + 0.1;
      this.queue = [];
    }
    while (this.next < now + AHEAD + 0.1) this.writeNext();
    const until = now + AHEAD;
    if (this.queue.length === 0 || this.queue[0]!.time > until) return;
    let i = 0;
    for (; i < this.queue.length && this.queue[i]!.time <= until; i++) {
      const n = this.queue[i]!;
      this.sampler.play(n.instrument, n.midi, Math.max(now, n.time), n.seconds, n.velocity);
    }
    this.queue.splice(0, i);
  }

  dispose(): void {
    this.running = false;
    this.queue = [];
    this.sampler.dispose();
  }

  /** Fetch this theme's orchestra, and let the last one go home. */
  private async gather(): Promise<void> {
    if (!this.running) return;
    const { theme } = this;
    const wanted = orchestra(theme);
    await this.bank.warm('music', wanted);
    if (theme === this.theme) this.bank.keepOnly('music', wanted);
  }

  /** Begin a new section at the next bar, or for something urgent at the next pair of beats. */
  private turn(urgent: boolean, strike = false): void {
    this.performance = null;
    if (!this.running) return;
    const { now } = this.mixer;
    if (urgent && this.next > now) {
      const half = (this.next - this.barStarted) / 2;
      let at = this.barStarted + half;
      while (at < now + 0.12) at += half;
      if (at < this.next - 0.01) {
        this.next = at;
        this.queue = this.queue.filter((n) => n.time < at - 0.01);
      }
    }
    this.sampler.release(this.next, urgent ? 0.14 : 0.5);
    if (strike) this.strike(this.next);
  }

  /** The hit that says something has changed. */
  private strike(at: number): void {
    const room = at - this.mixer.now;
    if (room > 0.9) this.sampler.play('swell', null, this.mixer.now + 0.02, 2, 0.3);
    for (const [instrument, velocity] of [['cymbal', 0.42], ['bass-drum', 0.8], ['timpani', 0.7]] as const) {
      this.sampler.play(instrument, instrument === 'timpani' ? this.theme.root - 5 : null, at, 3, velocity);
    }
  }

  private writeNext(): void {
    if (!this.performance || this.bar >= BARS) this.open();
    const p = this.performance!;
    const beat = this.secondsPerBeat;
    const t = this.next;
    for (const n of writeBar(p, this.bar, this.fierce)) this.queue.push({ ...n, time: t + n.at * beat, seconds: n.beats * beat });
    this.queue.sort((a, b) => a.time - b.time);
    this.log.push({ mood: this.score.id, theme: this.theme.id, section: this.score.sections.indexOf(p.section), bar: this.bar, variation: p.variation });
    if (this.log.length > 400) this.log.splice(0, 200);
    this.bar++;
    this.barStarted = t;
    this.next = t + beat * 4;
  }

  /** Choose what to play next. */
  private open(): void {
    if (this.bar >= BARS && this.score.once && this.performance) {
      this.after = this.score.id;
      this.score = scores.get(this.score.next ?? 'aftermath')!;
    }
    const { score, theme, rng } = this;
    const section = rng.pick(score.sections.length > 1 ? score.sections.filter((s) => s !== this.section) : score.sections);
    const borrow = FIGHTS.has(score.id) && this.rivalTheme !== null && this.rivalTheme !== theme && section.phrase !== null && rng.next() < BORROW;
    const tune = borrow ? this.rivalTheme! : theme;
    this.section = section;
    this.performance = {
      theme, tune, score, section, rng,
      chords: chordsFor(theme, tune, section, rng),
      variation: score.once ? 'plain' : VARIATIONS[this.sectionsPlayed === 0 ? 0 : rng.int(0, VARIATIONS.length - 1)]!,
    };
    this.sectionsPlayed++;
    this.bar = 0;
  }
}
