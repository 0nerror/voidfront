import { cockpitVoices, takeOf, type CockpitLine } from '@/data/sound';
import type { Disposable } from '../core/Disposer';
import type { CuePlayer } from './CuePlayer';
import { LoopVoice } from './LoopVoice';
import type { Mixer } from './Mixer';
import type { SampleBank } from './SampleBank';

/** What someone says, for the subtitles. */
export interface Line {
  id: number;
  /** Character id, or empty for a voice with no face. */
  who: string;
  /** What to call a voice with no face. */
  name: string;
  text: string;
}

export interface Speech {
  who: string;
  text: string;
  /** Shown when `who` is nobody in particular. */
  name?: string;
  /** Whose recording to use, if not `who`. */
  voice?: string;
  /** Story and orders are always heard. Chatter gives way, and goes stale. */
  weight?: 'story' | 'chatter';
  /** Broken up by damage. */
  distress?: boolean;
  /** Which set it comes over. */
  set?: SetId;
}

/** Radio sets: how much of a voice each lets through. */
const SETS = {
  /** Between ships of a wing. */
  wing: { low: 340, high: 3900, drive: 1.7, gain: 1.15, hiss: 0.05 },
  /** A carrier's transmitter: stronger and cleaner. */
  command: { low: 210, high: 5200, drive: 1.25, gain: 1.1, hiss: 0.03 },
  /** Intercepted: narrow and overdriven. */
  enemy: { low: 480, high: 2800, drive: 3.2, gain: 0.95, hiss: 0.09 },
  /** The ship's own voice, from a small speaker by the pilot's head. */
  cockpit: { low: 260, high: 6500, drive: 1.1, gain: 0.95, hiss: 0 },
  /** In the same room. */
  room: { low: 90, high: 9500, drive: 1, gain: 1.05, hiss: 0 },
} as const;
export type SetId = keyof typeof SETS;

/** More than this many waiting and the oldest chatter is dropped. */
const BACKLOG = 6;
/** Seconds after which chatter is old news. */
const STALE = 4;
/** Quiet between one voice and the next. */
const GAP = 0.32;
/** Least seconds before the ship repeats a warning. */
const REPEAT: Record<CockpitLine, number> = { missile: 7, shields: 14, restored: 14, hull: 30, engine: 18, boundary: 9, collision: 9, rearmed: 4 };

/** How long a warning waits for whoever is talking. */
const PATIENCE = 2.5;

/** Seconds a line stays up when nobody can be heard saying it. */
export const readingTime = (text: string): number => Math.max(2.4, 1.2 + text.length * 0.052);

interface Waiting extends Required<Omit<Speech, 'set'>> {
  set: SetId;
  id: number;
  age: number;
}

/**
 * The radio. One voice at a time, most important first. This is also the clock for the subtitles:
 * a line is on screen exactly as long as it is being said, and for as long as it takes to read when
 * sound is off, so the story never depends on being able to hear it.
 */
export class Comms implements Disposable {
  /** Called when a line begins, and with null when the air is clear. */
  onLine: (line: Line | null) => void = () => {};
  /** Called as a briefing moves from line to line, and with null when it ends. */
  onRecite: (text: string | null) => void = () => {};
  faction = 'terran';
  private readonly waiting: Waiting[] = [];
  private current: Waiting | null = null;
  private left = 0;
  private gap = 0;
  private spoken = 0;
  private voice: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private readonly sets = new Map<SetId, AudioNode>();
  private readonly nodes: AudioNode[] = [];
  private hiss: LoopVoice | null = null;
  private desk: { mixer: Mixer; cues: CuePlayer } | null = null;
  private readonly warned = new Map<CockpitLine, number>();
  private clock = 0;
  private alert = 0;
  private owed: { line: CockpitLine; until: number } | null = null;
  /** When the voice now speaking will finish, on the context's clock. */
  private endsAt = 0;
  private script: { lines: ReadonlyArray<{ who: string; text: string }>; at: number } | null = null;
  private held = false;

  constructor(private readonly bank: SampleBank) {}

  /** Once there is something to play through. */
  connect(mixer: Mixer, cues: CuePlayer): void {
    this.desk = { mixer, cues };
    this.hiss = new LoopVoice(mixer, this.bank, 'radio-hiss', 'comms');
  }

  get speaking(): boolean {
    return this.current !== null || this.alert > 0;
  }

  get backlog(): number {
    return this.waiting.length;
  }

  say({ who, text, name = '', voice = who, weight = 'story', distress = false, set = 'wing' }: Speech): void {
    const line: Waiting = { who, text, name, voice, weight, distress, set, id: ++this.spoken, age: 0 };
    if (weight === 'chatter' && (this.waiting.some((w) => w.weight === 'story') || this.waiting.length > 1)) return;
    this.waiting.push(line);
    if (this.waiting.length <= BACKLOG) return;
    const old = this.waiting.findIndex((w) => w.weight === 'chatter');
    this.waiting.splice(Math.max(0, old), 1);
  }

  /** A warning from the ship itself. It waits a moment for a gap, then is no longer worth saying. */
  warn(line: CockpitLine): void {
    if (!this.desk || this.clock - (this.warned.get(line) ?? -Infinity) < REPEAT[line]) return;
    this.owed = { line, until: this.clock + PATIENCE };
  }

  /** Returns whether it could be said. */
  private announce(line: CockpitLine): boolean {
    const text = (cockpitVoices.get(this.faction) ?? cockpitVoices.get('terran')!).lines[line];
    const seconds = this.utter(`cockpit-${cockpitVoices.has(this.faction) ? this.faction : 'terran'}`, text, 'cockpit', false);
    if (seconds === null) return false;
    this.alert = seconds + 0.15;
    this.warned.set(line, this.clock);
    this.desk!.mixer.duck('radio', seconds, 0.6);
    return true;
  }

  /** Read a conversation aloud, as in a briefing room. */
  recite(lines: ReadonlyArray<{ who: string; text: string }>): void {
    this.clear();
    if (lines.length === 0) return;
    this.script = { lines, at: -1 };
    this.gap = 0.5;
  }

  /** Every frame. `live` is false while the game is paused. */
  update(dt: number, live: boolean): void {
    if (this.script) this.held = false;
    else if (!live) {
      this.hold();
      return;
    }
    if (this.held) this.resume();
    this.clock += dt;
    this.alert = Math.max(0, this.alert - dt);
    for (let i = this.waiting.length - 1; i >= 0; i--) {
      const w = this.waiting[i]!;
      w.age += dt;
      if (w.weight === 'chatter' && w.age > STALE) this.waiting.splice(i, 1);
    }
    this.hiss?.set(this.current && this.voice ? SETS[this.current.set].hiss : 0, 1, 19000, 0, 0.03);
    if (this.current) {
      this.left = this.voice && this.desk ? this.endsAt - this.desk.mixer.now : this.left - dt;
      if (this.left > 0) return;
      if (this.current.set !== 'room' && this.voice) this.desk?.cues.play('radio-close');
      this.voice = null;
      this.current = null;
      this.gap = this.script ? 0.45 : GAP;
      if (this.waiting.length === 0 && !this.script) this.onLine(null);
      return;
    }
    this.gap -= dt;
    if (this.gap > 0 || this.alert > 0) return;
    const { owed } = this;
    this.owed = null;
    if (this.script) this.nextOfScript();
    else if (!owed || owed.until < this.clock || !this.announce(owed.line)) this.nextWaiting();
  }

  /** Stop talking and forget what was going to be said. */
  clear(): void {
    this.waiting.length = 0;
    this.cut();
    if (this.current) this.onLine(null);
    this.current = null;
    if (this.script) this.onRecite(null);
    this.script = null;
    this.held = false;
    this.owed = null;
    this.alert = this.gap = 0;
    this.desk?.mixer.release('radio');
    this.desk?.mixer.release('briefing');
    this.hiss?.set(0);
  }

  /** Stop reading aloud, if that is what is going on. */
  hush(): void {
    if (this.script) this.clear();
  }

  dispose(): void {
    this.cut();
    this.hiss?.dispose();
    for (const n of this.nodes) n.disconnect();
    this.onLine = this.onRecite = () => {};
  }

  private nextOfScript(): void {
    const script = this.script!;
    const line = script.lines[++script.at];
    if (!line) {
      this.script = null;
      this.onRecite(null);
      this.desk?.mixer.release('briefing');
      return;
    }
    this.onRecite(line.text);
    this.begin({ who: line.who, text: line.text, name: '', voice: line.who, weight: 'story', distress: false, set: 'room', id: ++this.spoken, age: 0 });
  }

  private nextWaiting(): void {
    if (this.waiting.length === 0) return;
    const story = this.waiting.findIndex((w) => w.weight === 'story');
    const [line] = this.waiting.splice(Math.max(0, story), 1);
    this.begin(line!);
    this.onLine({ id: line!.id, who: line!.who, name: line!.name, text: line!.text });
  }

  private begin(line: Waiting): void {
    this.current = line;
    const seconds = this.utter(line.voice, line.text, line.set, line.distress);
    this.left = seconds ?? readingTime(line.text);
    this.desk?.mixer.duck(line.set === 'room' ? 'briefing' : 'radio', this.left + (line.set === 'room' ? 0.8 : 0.1));
  }

  /** Say it, if there is a recording and a way to play it. Returns how long it takes. */
  private utter(who: string, text: string, set: SetId, distress: boolean): number | null {
    const take = takeOf(who, text);
    const slice = take && this.bank.voice(take);
    if (!slice || !this.desk || this.desk.mixer.context.state !== 'running') return null;
    const { mixer, cues } = this.desk;
    this.cut();
    const radio = set !== 'room' && set !== 'cockpit';
    const lead = radio ? 0.09 : 0;
    if (radio) cues.play(distress || set === 'enemy' ? 'radio-burst' : 'radio-open');
    const source = new AudioBufferSourceNode(mixer.context, { buffer: slice.buffer });
    const gain = new GainNode(mixer.context, { gain: 1 });
    const at = mixer.now + lead;
    if (distress) {
      // The signal drops out here and there, but never for long enough to lose a word
      for (let t = 0.25; t < slice.seconds; t += 0.22 + Math.random() * 0.5) {
        gain.gain.setValueAtTime(0.25, at + t);
        gain.gain.setValueAtTime(1, at + t + 0.03 + Math.random() * 0.03);
      }
    }
    source.connect(gain).connect(this.through(set));
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start(at, slice.start, slice.seconds);
    this.voice = { source, gain };
    this.endsAt = at + slice.seconds;
    return slice.seconds + lead;
  }

  private cut(): void {
    if (!this.voice || !this.desk) return;
    const { source, gain } = this.voice;
    const { now } = this.desk.mixer;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(0, now, 0.012);
    source.stop(now + 0.07);
    this.voice = null;
  }

  private hold(): void {
    if (this.held) return;
    this.held = true;
    this.cut();
    this.hiss?.set(0);
    this.desk?.mixer.release('radio');
  }

  /** Whoever was cut off by a pause says it again from the top. */
  private resume(): void {
    this.held = false;
    if (this.current && this.left > 0.5) this.begin(this.current);
  }

  private through(id: SetId): AudioNode {
    let input = this.sets.get(id);
    if (input) return input;
    const { mixer } = this.desk!;
    const { context } = mixer;
    const { low, high, drive, gain } = SETS[id];
    const chain: AudioNode[] = [
      new BiquadFilterNode(context, { type: 'highpass', frequency: low, Q: 0.7 }),
      new BiquadFilterNode(context, { type: 'highpass', frequency: low, Q: 0.7 }),
      // Even the level first, so that quiet words survive engines and gunfire
      new DynamicsCompressorNode(context, { threshold: -26, ratio: 3.5, knee: 10, attack: 0.004, release: 0.12 }),
      new WaveShaperNode(context, { curve: saturation(drive), oversample: '2x' }),
      // Consonants live here
      new BiquadFilterNode(context, { type: 'peaking', frequency: Math.min(2600, high * 0.7), Q: 0.8, gain: id === 'room' ? 1.5 : 4 }),
      new BiquadFilterNode(context, { type: 'lowpass', frequency: high, Q: 0.7 }),
      new GainNode(context, { gain }),
    ];
    chain.reduce((from, to) => from.connect(to)).connect(mixer.bus('comms'));
    this.nodes.push(...chain);
    input = chain[0]!;
    this.sets.set(id, input);
    return input;
  }
}

function saturation(amount: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / 512 - 1) * amount;
    curve[i] = Math.tanh(x) / Math.tanh(amount);
  }
  return curve;
}
