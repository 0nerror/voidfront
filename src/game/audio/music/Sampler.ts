import { instruments, mix } from '@/data/sound';
import type { Disposable } from '../../core/Disposer';
import type { Mixer } from '../Mixer';
import type { SampleBank } from '../SampleBank';

interface Strip {
  input: GainNode;
  pan: StereoPannerNode;
  send: GainNode;
}

interface Playing {
  source: AudioBufferSourceNode;
  gain: GainNode;
  level: number;
  ends: number;
  held: boolean;
}

/** Seconds the hall rings. */
const HALL = 2.7;
/** How much of each instrument goes to the hall. */
const WET = 0.34;

/** Plays notes on recorded instruments, all in the same hall. */
export class Sampler implements Disposable {
  private readonly strips = new Map<string, Strip>();
  private readonly playing = new Set<Playing>();
  private readonly hall: ConvolverNode;
  private readonly wet: GainNode;
  private readonly out: GainNode;
  private round = 0;

  constructor(private readonly mixer: Mixer, private readonly bank: SampleBank) {
    const { context } = mixer;
    this.out = new GainNode(context);
    this.hall = new ConvolverNode(context, { buffer: impulse(context) });
    this.wet = new GainNode(context, { gain: 0.9 });
    this.hall.connect(this.wet).connect(this.out).connect(mixer.bus('music'));
  }

  get voices(): number {
    return this.playing.size;
  }

  /** `midi` is null for drums. Times are on the context's clock. */
  play(id: string, midi: number | null, at: number, seconds: number, velocity: number): boolean {
    const def = instruments[id];
    const sample = this.bank.instrument(id);
    if (!def || !sample || velocity <= 0.01) return false;
    if (this.playing.size >= mix.buses.music.voices && velocity < 0.6) return false;
    const zone = this.zone(def.zones, midi);
    const [start, length, own] = zone as [number, number, number?];
    const rate = midi === null || own === undefined ? 1 : 2 ** ((midi - own) / 12);
    const { context } = this.mixer;
    const from = Math.max(0, start + sample.shift);
    const source = new AudioBufferSourceNode(context, { buffer: sample.buffer, playbackRate: rate });
    // Softly played instruments are duller, not just quieter
    const tone = new BiquadFilterNode(context, { type: 'lowpass', Q: 0.3, frequency: Math.min(18000, 1500 + 15000 * Math.min(1, velocity) ** 1.3) });
    const gain = new GainNode(context, { gain: 0 });
    source.connect(tone).connect(gain).connect(this.strip(id, def.pan).input);
    const attack = def.held ? 0.035 + 0.05 * (1 - Math.min(1, velocity)) : 0.001;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(velocity, at + attack);
    let ends = at + length / rate;
    if (def.held) {
      source.loop = true;
      source.loopStart = from + zone[3]!;
      source.loopEnd = from + zone[3]! + zone[4]!;
      ends = at + seconds;
      const release = 0.12 + Math.min(0.3, seconds * 0.12);
      gain.gain.setValueAtTime(velocity, Math.max(at + attack, ends - 0.03));
      gain.gain.setTargetAtTime(0, Math.max(at + attack, ends - 0.03), release);
      source.start(at, from);
      source.stop(ends + release * 5);
    } else source.start(at, from, length);
    const note: Playing = { source, gain, level: velocity, ends, held: def.held };
    this.playing.add(note);
    source.onended = () => {
      this.playing.delete(note);
      for (const node of [source, tone, gain]) node.disconnect();
    };
    return true;
  }

  /** End held notes at `at`, for a change of scene that will not wait for the bar line. */
  release(at: number, tau = 0.16): void {
    for (const n of this.playing) {
      if (!n.held || n.ends <= at) continue;
      n.gain.gain.cancelScheduledValues(at);
      n.gain.gain.setTargetAtTime(0, at, tau);
      n.source.stop(at + tau * 6);
      n.ends = at;
    }
  }

  dispose(): void {
    for (const n of this.playing) {
      n.source.stop();
      n.source.disconnect();
    }
    this.playing.clear();
    for (const s of this.strips.values()) for (const node of [s.input, s.pan, s.send]) node.disconnect();
    for (const node of [this.hall, this.wet, this.out]) node.disconnect();
  }

  /** The recording nearest in pitch, or for a drum the next in turn. */
  private zone(zones: readonly number[][], midi: number | null): number[] {
    this.round++;
    if (midi === null) return zones[this.round % zones.length]!;
    let best: number[][] = [];
    let gap = Infinity;
    for (const z of zones) {
      const g = Math.abs((z[2] ?? midi) - midi);
      if (g < gap - 0.75) {
        best = [z];
        gap = g;
      } else if (g < gap + 0.75) best.push(z);
    }
    return best[this.round % best.length]!;
  }

  private strip(id: string, pan: number): Strip {
    let s = this.strips.get(id);
    if (s) return s;
    const { context } = this.mixer;
    s = { input: new GainNode(context), pan: new StereoPannerNode(context, { pan: pan * 0.75 }), send: new GainNode(context, { gain: WET }) };
    s.input.connect(s.pan).connect(this.out);
    s.pan.connect(s.send).connect(this.hall);
    this.strips.set(id, s);
    return s;
  }
}

/** A concert hall: early reflections, then a tail that darkens as it dies. Different in each ear. */
function impulse(context: BaseAudioContext): AudioBuffer {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(2, Math.floor(HALL * rate), rate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    let seed = 7919 * (c + 1);
    const random = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    let low = 0;
    let energy = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / rate;
      const open = Math.exp(-t * 2.2);
      low += (random() - low) * (0.06 + 0.5 * open);
      data[i] = t < 0.018 ? 0 : low * Math.exp((-6.9 * t) / HALL) * Math.min(1, (t - 0.018) / 0.03);
    }
    for (const [ms, g] of [[23, 0.5], [31, 0.42], [47, 0.33], [61, 0.25]] as const) data[Math.floor(((ms + c * 3.7) / 1000) * rate)]! += g * 0.4;
    for (const v of data) energy += v * v;
    const scale = 1 / Math.sqrt(energy);
    for (let i = 0; i < data.length; i++) data[i]! *= scale;
  }
  return buffer;
}
