import { cockpitVoices, takeOf, type CockpitLine } from '@/data/sound';
import type { Disposable } from '../core/Disposer';
import type { Mixer } from './Mixer';
import type { SampleBank } from './SampleBank';

/** Least seconds before the ship repeats a warning. */
const REPEAT: Record<CockpitLine, number> = { missile: 7, shields: 14, restored: 14, hull: 30, engine: 18, boundary: 9, collision: 9, rearmed: 4 };
/** How long a warning waits for the one before it, after which it is old news. */
const PATIENCE = 2.5;

/** The recording a ship of this faction speaks with. */
export const shipVoice = (faction: string): string => `cockpit-${cockpitVoices.has(faction) ? faction : 'terran'}`;

/** The ship's computer, from a small speaker by the pilot's head. The only voice in the game: people are read, not heard. */
export class ShipVoice implements Disposable {
  faction = 'terran';
  private mixer: Mixer | null = null;
  private chain: AudioNode[] = [];
  private voice: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private readonly warned = new Map<CockpitLine, number>();
  private owed: { line: CockpitLine; until: number } | null = null;
  private clock = 0;
  private left = 0;

  constructor(private readonly bank: SampleBank) {}

  /** Once there is something to play through. */
  connect(mixer: Mixer): void {
    const { context } = mixer;
    this.mixer = mixer;
    this.chain = [
      new BiquadFilterNode(context, { type: 'highpass', frequency: 260, Q: 0.7 }),
      // Even the level, so that quiet words survive engines and gunfire
      new DynamicsCompressorNode(context, { threshold: -26, ratio: 3.5, knee: 10, attack: 0.004, release: 0.12 }),
      // Consonants live here
      new BiquadFilterNode(context, { type: 'peaking', frequency: 2600, Q: 0.8, gain: 4 }),
      new BiquadFilterNode(context, { type: 'lowpass', frequency: 6500, Q: 0.7 }),
      new GainNode(context, { gain: 0.95 }),
    ];
    this.chain.reduce((from, to) => from.connect(to)).connect(mixer.bus('comms'));
  }

  get speaking(): boolean {
    return this.left > 0;
  }

  warn(line: CockpitLine): void {
    if (!this.mixer || this.clock - (this.warned.get(line) ?? -Infinity) < REPEAT[line]) return;
    this.owed = { line, until: this.clock + PATIENCE };
  }

  /** Every frame. `live` is false while the game is paused. */
  update(dt: number, live: boolean): void {
    if (!live) {
      this.clear();
      return;
    }
    this.clock += dt;
    this.left = Math.max(0, this.left - dt);
    const { owed } = this;
    if (!owed || this.left > 0) return;
    this.owed = null;
    if (owed.until >= this.clock) this.say(owed.line);
  }

  /** Stop talking, and forget what was going to be said. */
  clear(): void {
    this.owed = null;
    this.left = 0;
    if (!this.voice || !this.mixer) return;
    const { source, gain } = this.voice;
    const { now } = this.mixer;
    gain.gain.setTargetAtTime(0, now, 0.012);
    source.stop(now + 0.07);
    this.voice = null;
    this.mixer.release('radio');
  }

  /** A fresh ship, which has not warned of anything yet. */
  reset(): void {
    this.clear();
    this.warned.clear();
  }

  dispose(): void {
    this.clear();
    for (const n of this.chain) n.disconnect();
  }

  private say(line: CockpitLine): void {
    const { mixer } = this;
    const id = shipVoice(this.faction);
    const take = takeOf(id, cockpitVoices.get(id.slice('cockpit-'.length))!.lines[line]);
    const slice = take && this.bank.voice(take);
    if (!slice || !mixer || mixer.context.state !== 'running') return;
    const source = new AudioBufferSourceNode(mixer.context, { buffer: slice.buffer });
    const gain = new GainNode(mixer.context);
    source.connect(gain).connect(this.chain[0]!);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      if (this.voice?.source === source) this.voice = null;
    };
    source.start(mixer.now, slice.start, slice.seconds);
    this.voice = { source, gain };
    this.left = slice.seconds + 0.15;
    this.warned.set(line, this.clock);
    mixer.duck('radio', slice.seconds, 0.6);
  }
}
