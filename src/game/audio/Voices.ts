import { mix, type Bus } from '@/data/sound';
import type { Disposable } from '../core/Disposer';
import type { Mixer } from './Mixer';
import type { Slice } from './SampleBank';

export interface Shot {
  gain: number;
  /** -1 left to 1 right. */
  pan?: number;
  /** Playback rate. */
  rate?: number;
  /** Lowpass in Hz, for distance. */
  cutoff?: number;
  priority?: number;
  /** Seconds from now. */
  delay?: number;
}

interface Channel {
  filter: BiquadFilterNode;
  gain: GainNode;
  pan: StereoPannerNode;
  source: AudioBufferSourceNode | null;
  bus: Bus | null;
  priority: number;
  level: number;
  began: number;
  ends: number;
}

/** A sound may not be cut off before its attack has been heard, seconds. */
const ATTACK = 0.07;
const FADE = 0.018;
/** Above this a lowpass does nothing worth hearing. */
export const OPEN = 19000;

/**
 * One-shot sounds. The filter, gain and pan of each voice are made once and reused; only the
 * source, which browsers insist on, is new each time. When a bus is full the least important
 * sound that has had its say makes room, and if all matter more, the new one is not played.
 */
export class Voices implements Disposable {
  private readonly channels: Channel[] = [];

  constructor(private readonly mixer: Mixer) {}

  get playing(): number {
    const { now } = this.mixer;
    return this.channels.filter((c) => c.source && c.ends > now).length;
  }

  on(bus: Bus): number {
    const { now } = this.mixer;
    return this.channels.filter((c) => c.source && c.bus === bus && c.ends > now).length;
  }

  /** Returns whether it was played. */
  play(slice: Slice, bus: Bus, { gain, pan = 0, rate = 1, cutoff = OPEN, priority = 1, delay = 0 }: Shot): boolean {
    if (gain < 0.002) return false;
    const { now, context } = this.mixer;
    if (!this.makeRoom(bus, priority, gain, now)) return false;
    const c = this.idle(now);
    const at = now + delay;
    if (c.bus !== bus) {
      c.pan.disconnect();
      c.pan.connect(this.mixer.bus(bus));
      c.bus = bus;
    }
    c.filter.frequency.cancelScheduledValues(0);
    c.filter.frequency.setValueAtTime(Math.min(cutoff, OPEN), at);
    c.gain.gain.cancelScheduledValues(0);
    c.gain.gain.setValueAtTime(gain, at);
    c.pan.pan.cancelScheduledValues(0);
    c.pan.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), at);
    const source = new AudioBufferSourceNode(context, { buffer: slice.buffer, playbackRate: rate });
    source.connect(c.filter);
    source.onended = () => {
      source.disconnect();
      if (c.source === source) c.source = null;
    };
    source.start(at, slice.start, slice.seconds);
    Object.assign(c, { source, priority, level: gain, began: at, ends: at + slice.seconds / rate });
    return true;
  }

  /** Quietly stop everything, or everything on one bus. */
  silence(bus: Bus | null = null, fade = 0.15): void {
    for (const c of this.channels) if (c.source && (!bus || c.bus === bus)) this.cut(c, fade);
  }

  dispose(): void {
    for (const c of this.channels) {
      c.source?.stop();
      c.source?.disconnect();
      for (const node of [c.filter, c.gain, c.pan]) node.disconnect();
    }
    this.channels.length = 0;
  }

  private makeRoom(bus: Bus, priority: number, gain: number, now: number): boolean {
    const busy = this.channels.filter((c) => c.source && c.bus === bus && c.ends > now);
    if (busy.length < mix.buses[bus].voices) return true;
    let weakest: Channel | null = null;
    let least = Infinity;
    for (const c of busy) {
      if (now - c.began < ATTACK && c.priority >= priority) continue;
      const left = Math.max(0, (c.ends - now) / (c.ends - c.began));
      const worth = c.priority + c.level * left * 2;
      if (worth < least) {
        least = worth;
        weakest = c;
      }
    }
    if (!weakest || least > priority + gain * 2) return false;
    this.cut(weakest, FADE);
    return true;
  }

  private cut(c: Channel, fade: number): void {
    const { now } = this.mixer;
    c.gain.gain.cancelScheduledValues(now);
    c.gain.gain.setValueAtTime(c.level, now);
    c.gain.gain.linearRampToValueAtTime(0, now + fade);
    c.source?.stop(now + fade);
    c.ends = now; // no longer counts, but the channel is not free until the source has ended
  }

  private idle(now: number): Channel {
    const free = this.channels.find((c) => !c.source && c.ends <= now);
    if (free) return free;
    const { context } = this.mixer;
    const filter = new BiquadFilterNode(context, { type: 'lowpass', frequency: OPEN, Q: 0.4 });
    const gain = new GainNode(context, { gain: 0 });
    const pan = new StereoPannerNode(context);
    filter.connect(gain).connect(pan);
    const channel: Channel = { filter, gain, pan, source: null, bus: null, priority: 0, level: 0, began: 0, ends: 0 };
    this.channels.push(channel);
    return channel;
  }
}
