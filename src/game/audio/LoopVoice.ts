import type { Bus } from '@/data/sound';
import type { Disposable } from '../core/Disposer';
import { glide, type Mixer } from './Mixer';
import type { SampleBank } from './SampleBank';
import { OPEN } from './Voices';

/** Every loop now sounding. Tests check that it empties. */
export const sounding = new Set<LoopVoice>();
/** Seconds a loop may sit at nothing before its source is let go. */
const LINGER = 0.6;

/**
 * A sound with no end: an engine layer, a missile motor, the hum of a cockpit. It starts when it is
 * first given some gain, and frees its source once it has been silent for a moment.
 */
export class LoopVoice implements Disposable {
  private source: AudioBufferSourceNode | null = null;
  private readonly filter: BiquadFilterNode;
  private readonly level: GainNode;
  private readonly panner: StereoPannerNode;
  private gain = 0;
  private rate = 1;
  private cutoff = OPEN;
  private pan = 0;
  private quietSince = 0;

  constructor(private readonly mixer: Mixer, private readonly bank: SampleBank, readonly id: string, bus: Bus) {
    const { context } = mixer;
    this.filter = new BiquadFilterNode(context, { type: 'lowpass', frequency: OPEN, Q: 0.5 });
    this.level = new GainNode(context, { gain: 0 });
    this.panner = new StereoPannerNode(context);
    this.filter.connect(this.level).connect(this.panner).connect(mixer.bus(bus));
  }

  get active(): boolean {
    return this.source !== null;
  }

  /** The gain it was last asked for. */
  get wanted(): number {
    return this.gain;
  }

  /** Call every frame. `tau` is how fast it follows. */
  set(gain: number, rate = 1, cutoff = OPEN, pan = 0, tau = 0.05): void {
    const { now } = this.mixer;
    if (gain > 0.001) {
      this.quietSince = now;
      if (!this.source && !this.start(rate)) return;
    } else {
      gain = 0;
      if (this.source && now - this.quietSince > LINGER + tau * 4) this.stop();
      if (!this.source) return;
    }
    // Parameters keep a list of every change, so only say what has moved
    if (Math.abs(gain - this.gain) > 0.004 * Math.max(gain, 0.1) || (gain === 0 && this.gain !== 0)) glide(this.level.gain, (this.gain = gain), now, tau);
    if (Math.abs(rate - this.rate) > 0.0015) glide(this.source!.playbackRate, (this.rate = rate), now, tau);
    if (Math.abs(cutoff - this.cutoff) > this.cutoff * 0.02) glide(this.filter.frequency, (this.cutoff = Math.min(cutoff, OPEN)), now, tau);
    if (Math.abs(pan - this.pan) > 0.01) glide(this.panner.pan, (this.pan = pan), now, tau);
  }

  dispose(): void {
    this.stop();
    for (const node of [this.filter, this.level, this.panner]) node.disconnect();
  }

  private start(rate: number): boolean {
    const loop = this.bank.loop(this.id);
    if (!loop) return false;
    const { context, now } = this.mixer;
    const { buffer, start } = loop;
    // Start anywhere, so that two of the same loop are never in step
    this.source = new AudioBufferSourceNode(context, { buffer, loop: true, loopStart: start, loopEnd: start + loop.loop, playbackRate: rate });
    this.source.connect(this.filter);
    this.source.start(now, start + Math.random() * loop.loop);
    this.level.gain.cancelScheduledValues(0);
    this.level.gain.setValueAtTime(0, now);
    this.gain = 0;
    this.rate = rate;
    sounding.add(this);
    return true;
  }

  private stop(): void {
    if (!this.source) return;
    this.source.stop();
    this.source.disconnect();
    this.source = null;
    this.gain = 0;
    sounding.delete(this);
  }
}
