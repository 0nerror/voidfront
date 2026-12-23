import { BUSES, mix, VOLUMES, type Bus, type Volumes } from '@/data/sound';
import type { Disposable } from '../core/Disposer';
import { clamp } from '../core/math';

const db = (d: number): number => 10 ** (d / 20);
/** Sliders are loudness, not amplitude: halfway should sound about half as loud. */
export const taper = (v: number): number => clamp(v, 0, 1) ** 2;
/** Browsers lift the output of a compressor to make up for what it takes off. This undoes that. */
const makeup = (thresholdDb: number, ratio: number): number => db((thresholdDb - thresholdDb / ratio) * 0.6);

export const DEFAULT_VOLUMES: Volumes = { master: 0.85, music: 0.75, engines: 0.85, weapons: 0.85, explosions: 0.9, environment: 0.75, comms: 0.9, interface: 0.75 };

interface Strip {
  /** Sources connect here. */
  input: GainNode;
  /** Pushed down by ducking. */
  duck: GainNode;
  /** The player's volume setting. */
  level: GainNode;
  /** What the canopy lets through. Only for things outside the ship. */
  canopy: { cut: BiquadFilterNode; low: BiquadFilterNode } | null;
  meter: AnalyserNode | null;
}

/** Buses heard through the hull when sitting inside it. */
const OUTSIDE: readonly Bus[] = ['weapons', 'explosions'];

export interface Reading {
  peak: number;
  rms: number;
}

/**
 * The desk every sound goes through. Each category has a bus: input, canopy, ducking, volume.
 * The buses meet in a gentle compressor that glues them, a limiter that catches what is left, and
 * a soft ceiling that nothing passes, so a battleship can go up without the output clipping.
 */
export class Mixer implements Disposable {
  private readonly strips: Record<Bus, Strip>;
  private readonly master: GainNode;
  private readonly tail: AudioNode[] = [];
  private masterMeter: AnalyserNode | null = null;
  private readonly out: WaveShaperNode;
  private readonly active = new Map<string, { until: number; amount: number }>();
  private readonly volumes: Volumes = { ...DEFAULT_VOLUMES };
  private readonly ducked: Record<Bus, number>;
  private scratch = new Float32Array(2048);

  constructor(readonly context: BaseAudioContext, destination: AudioNode = context.destination) {
    const glue = new DynamicsCompressorNode(context, { threshold: -17, knee: 14, ratio: 2.4, attack: 0.012, release: 0.24 });
    const glueTrim = new GainNode(context, { gain: makeup(-17, 2.4) * db(2.5) });
    const limiter = new DynamicsCompressorNode(context, { threshold: -4, knee: 3, ratio: 20, attack: 0.002, release: 0.11 });
    const limiterTrim = new GainNode(context, { gain: makeup(-4, 20) });
    // Nobody can hear below this, but it would eat the room everything else needs
    const floor = [0.54, 1.31].map((Q) => new BiquadFilterNode(context, { type: 'highpass', frequency: 28, Q }));
    this.out = new WaveShaperNode(context, { curve: ceiling(), oversample: 'none' });
    this.master = new GainNode(context, { gain: taper(this.volumes.master) });
    this.tail.push(this.master, ...floor, glue, glueTrim, limiter, limiterTrim, this.out);
    this.tail.reduce((from, to) => from.connect(to));
    this.out.connect(destination);
    this.strips = Object.fromEntries(BUSES.map((bus) => [bus, this.strip(bus)])) as Record<Bus, Strip>;
    this.ducked = Object.fromEntries(BUSES.map((bus) => [bus, 1])) as Record<Bus, number>;
  }

  get now(): number {
    return this.context.currentTime;
  }

  /** Where sources of this category connect. */
  bus(bus: Bus): AudioNode {
    return this.strips[bus].input;
  }

  setVolumes(volumes: Volumes): void {
    for (const key of VOLUMES) {
      if (volumes[key] === this.volumes[key]) continue;
      this.volumes[key] = volumes[key];
      const node = key === 'master' ? this.master : this.strips[key].level;
      glide(node.gain, taper(volumes[key]) * (key === 'master' ? 1 : mix.buses[key].trim), this.now, 0.02);
    }
  }

  /** Sitting under the canopy, or watching from outside. */
  set inside(inside: boolean) {
    const { cutoff, low } = mix.canopy[inside ? 'cockpit' : 'open'];
    for (const bus of OUTSIDE) {
      const canopy = this.strips[bus].canopy!;
      glide(canopy.cut.frequency, cutoff, this.now, 0.08);
      glide(canopy.low.gain, low, this.now, 0.08);
    }
  }

  /** Push other buses down for `seconds`. Kinds are in data/audio/mix.json. */
  duck(kind: string, seconds: number, amount = 1): void {
    const until = this.now + seconds;
    const held = this.active.get(kind);
    if (held && held.until > until && held.amount >= amount) return;
    this.active.set(kind, { until: Math.max(until, held?.until ?? 0), amount });
  }

  release(kind: string): void {
    this.active.delete(kind);
  }

  /** Once per frame: work out how far each bus is pushed down now. */
  update(): void {
    const { now } = this;
    for (const [kind, d] of this.active) if (d.until < now) this.active.delete(kind);
    for (const bus of BUSES) {
      let depth = 0;
      let attack = 0.4;
      for (const [kind, { amount }] of this.active) {
        const duck = mix.ducks[kind]!;
        const d = (duck.depth[bus] ?? 0) * amount;
        if (d > depth) {
          depth = d;
          attack = duck.attack;
        }
      }
      const target = db(-depth);
      if (Math.abs(target - this.ducked[bus]) < 0.004) continue;
      this.strips[bus].duck.gain.setTargetAtTime(target, now, target < this.ducked[bus] ? attack : 0.3);
      this.ducked[bus] = target;
    }
  }

  /** Where a bus, or the whole mix, can be listened to. */
  output(which: Bus | 'master'): AudioNode {
    return which === 'master' ? this.out : this.strips[which].level;
  }

  /** What a bus, or the whole mix, is putting out at this moment. */
  read(which: Bus | 'master'): Reading {
    const meter = which === 'master' ? (this.masterMeter ??= this.tap(this.output(which))) : (this.strips[which].meter ??= this.tap(this.output(which)));
    if (this.scratch.length !== meter.fftSize) this.scratch = new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(this.scratch);
    let peak = 0;
    let sum = 0;
    for (const v of this.scratch) {
      peak = Math.max(peak, Math.abs(v));
      sum += v * v;
    }
    return { peak, rms: Math.sqrt(sum / this.scratch.length) };
  }

  dispose(): void {
    for (const s of Object.values(this.strips)) for (const node of [s.input, s.canopy?.cut, s.canopy?.low, s.duck, s.level, s.meter]) node?.disconnect();
    for (const node of this.tail) node.disconnect();
    this.masterMeter?.disconnect();
  }

  private tap(node: AudioNode): AnalyserNode {
    const meter = new AnalyserNode(this.context, { fftSize: 2048, smoothingTimeConstant: 0 });
    node.connect(meter);
    return meter;
  }

  private strip(bus: Bus): Strip {
    const { context } = this;
    const input = new GainNode(context);
    const duck = new GainNode(context);
    const level = new GainNode(context, { gain: taper(this.volumes[bus]) * mix.buses[bus].trim });
    let canopy: Strip['canopy'] = null;
    if (OUTSIDE.includes(bus)) {
      canopy = {
        cut: new BiquadFilterNode(context, { type: 'lowpass', frequency: mix.canopy.open.cutoff, Q: 0.5 }),
        low: new BiquadFilterNode(context, { type: 'lowshelf', frequency: 150, gain: 0 }),
      };
      input.connect(canopy.cut).connect(canopy.low).connect(duck);
    } else input.connect(duck);
    duck.connect(level).connect(this.master);
    return { input, duck, level, canopy, meter: null };
  }
}

/** Move a parameter to a value over roughly three times `tau` seconds. */
export function glide(param: AudioParam, value: number, now: number, tau: number): void {
  param.cancelScheduledValues(now);
  param.setTargetAtTime(value, now, tau);
}

/** Straight up to 0.8, then bends so that nothing leaves above 0.97. */
function ceiling(): Float32Array<ArrayBuffer> {
  const n = 4097;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    curve[i] = Math.sign(x) * (a < 0.8 ? a : 0.8 + 0.17 * Math.tanh((a - 0.8) / 0.17));
  }
  return curve;
}
