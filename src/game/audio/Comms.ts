import type { Disposable } from '../core/Disposer';
import type { CuePlayer } from './CuePlayer';
import { LoopVoice } from './LoopVoice';
import type { Mixer } from './Mixer';
import type { SampleBank } from './SampleBank';

/** What someone says, for the subtitles. */
export interface Line {
  id: number;
  /** Character id, or empty for someone with no face. */
  who: string;
  /** What to call someone with no face. */
  name: string;
  text: string;
}

export interface Speech {
  who: string;
  text: string;
  /** Shown when `who` is nobody in particular. */
  name?: string;
  /** Story and orders are always shown. Chatter gives way, and goes stale. */
  weight?: 'story' | 'chatter';
  /** Broken up by damage. */
  distress?: boolean;
  /** Which set it comes over. */
  set?: SetId;
}

/** Radio sets, by how much static each has: a wing's, a carrier's strong transmitter, and one that is being intercepted. */
const HISS = { wing: 0.07, command: 0.04, enemy: 0.11 } as const;
export type SetId = keyof typeof HISS;

/** More than this many waiting and the oldest chatter is dropped. */
const BACKLOG = 6;
/** Seconds after which chatter is old news. */
const STALE = 4;
/** Quiet between one message and the next. */
const GAP = 0.32;

/** Seconds a line stays up. */
export const readingTime = (text: string): number => Math.max(2.4, 1.2 + text.length * 0.052);

interface Waiting extends Required<Speech> {
  id: number;
  age: number;
}

/**
 * The radio. One message at a time, most important first, up for as long as it takes to read. People
 * are not voiced: what is heard is the set itself, clicking open and shut round a little static.
 */
export class Comms implements Disposable {
  /** Called when a line begins, and with null when the air is clear. */
  onLine: (line: Line | null) => void = () => {};
  private readonly waiting: Waiting[] = [];
  private current: Waiting | null = null;
  private left = 0;
  private gap = 0;
  private count = 0;
  private hiss: LoopVoice | null = null;
  private cues: CuePlayer | null = null;

  constructor(private readonly bank: SampleBank) {}

  /** Once there is something to play through. */
  connect(mixer: Mixer, cues: CuePlayer): void {
    this.cues = cues;
    this.hiss = new LoopVoice(mixer, this.bank, 'radio-hiss', 'comms');
  }

  get speaking(): boolean {
    return this.current !== null;
  }

  say({ who, text, name = '', weight = 'story', distress = false, set = 'wing' }: Speech): void {
    if (weight === 'chatter' && (this.waiting.some((w) => w.weight === 'story') || this.waiting.length > 1)) return;
    this.waiting.push({ who, text, name, weight, distress, set, id: ++this.count, age: 0 });
    if (this.waiting.length <= BACKLOG) return;
    const old = this.waiting.findIndex((w) => w.weight === 'chatter');
    this.waiting.splice(Math.max(0, old), 1);
  }

  /** Every frame. `live` is false while the game is paused. */
  update(dt: number, live: boolean): void {
    this.hiss?.set(live && this.current ? HISS[this.current.set] : 0, 1, 19000, 0, 0.03);
    if (!live) return;
    for (let i = this.waiting.length - 1; i >= 0; i--) {
      const w = this.waiting[i]!;
      w.age += dt;
      if (w.weight === 'chatter' && w.age > STALE) this.waiting.splice(i, 1);
    }
    if (this.current) {
      this.left -= dt;
      if (this.left > 0) return;
      this.cues?.play('radio-close');
      this.current = null;
      this.gap = GAP;
      if (this.waiting.length === 0) this.onLine(null);
      return;
    }
    this.gap -= dt;
    if (this.gap <= 0) this.next();
  }

  /** Clear the air, and forget what was going to be said. */
  clear(): void {
    this.waiting.length = 0;
    if (this.current) this.onLine(null);
    this.current = null;
    this.gap = 0;
    this.hiss?.set(0);
  }

  dispose(): void {
    this.hiss?.dispose();
    this.onLine = () => {};
  }

  private next(): void {
    if (this.waiting.length === 0) return;
    const story = this.waiting.findIndex((w) => w.weight === 'story');
    const line = this.waiting.splice(Math.max(0, story), 1)[0]!;
    this.current = line;
    this.left = readingTime(line.text);
    this.cues?.play(line.distress || line.set === 'enemy' ? 'radio-burst' : 'radio-open');
    this.onLine({ id: line.id, who: line.who, name: line.name, text: line.text });
  }
}
