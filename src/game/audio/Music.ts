import type { ThemeDef } from '@/data/schemas';
import { clamp, damp } from '../core/math';
import { Random } from '../core/random';

/** Seconds of music written ahead of the playhead. */
const AHEAD = 0.28;
const STEPS = 16;
const hertz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/**
 * A score played live from a few numbers per faction: chords, a bass line, drums and a motif,
 * each entering as the fight gets hotter. Nothing is recorded, so nothing loops audibly.
 */
export class Music {
  private readonly out: GainNode;
  private readonly rng = new Random(77);
  private theme: ThemeDef;
  private step = 0;
  private next = 0;
  private heat = 0;
  /** 0 calm .. 1 pitched battle. */
  intensity = 0.1;

  constructor(private readonly context: AudioContext, master: AudioNode, private readonly noise: AudioBuffer, theme: ThemeDef) {
    this.theme = theme;
    this.out = new GainNode(context, { gain: 0 });
    this.out.connect(master);
  }

  set volume(v: number) {
    this.out.gain.setTargetAtTime(v ** 1.6, this.context.currentTime, 0.4);
  }

  play(theme: ThemeDef): void {
    if (theme.id === this.theme.id) return;
    this.theme = theme;
    this.step = 0;
  }

  /** Once per frame. */
  update(dt: number): void {
    const now = this.context.currentTime;
    // Rises at once, dies away slowly, so a lull between passes keeps its tension
    this.heat = damp(this.heat, this.intensity, this.intensity > this.heat ? 1.6 : 0.18, dt);
    if (this.next < now) this.next = now + 0.05; // first call, or the tab was asleep
    const length = 60 / this.theme.bpm / 4;
    while (this.next < now + AHEAD) {
      this.write(this.step, this.next, length);
      this.next += length;
      this.step++;
    }
  }

  private write(step: number, at: number, sixteenth: number): void {
    const { theme, heat, rng } = this;
    const beat = step % STEPS;
    const bar = Math.floor(step / STEPS);
    const degree = theme.bars[bar % theme.bars.length]! - 1;
    const bright = clamp(heat, 0, 1);

    if (beat === 0) {
      for (const [i, third] of [0, 2, 4].entries()) {
        const f = hertz(this.note(degree + third, 1));
        this.tone(theme.wave, f * (1 + (i - 1) * 0.002), at, sixteenth * STEPS * 1.05, 0.028, 380 + bright * 900, 0.35);
        this.tone(theme.wave, f * 1.005, at, sixteenth * STEPS * 1.05, 0.02, 300 + bright * 700, 0.5);
      }
      this.tone('sine', hertz(this.note(degree, 0)), at, sixteenth * STEPS, 0.09, 400, 0.08);
    }
    // A thread of notes over the chords, thinner when calm
    if (beat % (heat > 0.45 ? 2 : 4) === 0 && rng.next() < 0.45 + bright * 0.4) {
      const pick = [0, 2, 4, 7, 9][Math.floor(rng.next() * 5)]!;
      this.tone('triangle', hertz(this.note(degree + pick, 2)), at, sixteenth * 3, 0.03 + bright * 0.014, 2400, 0.005);
    }
    if (heat > 0.3 && [0, 3, 6, 8, 11, 14].includes(beat)) {
      this.tone('sawtooth', hertz(this.note(degree + (beat === 11 ? 4 : 0), 0)), at, sixteenth * 1.8, 0.1 * clamp((heat - 0.3) * 4, 0, 1), 260 + bright * 420, 0.004);
    }
    if (heat > 0.5) {
      const level = clamp((heat - 0.5) * 4, 0.3, 1);
      if (beat === 0 || beat === 8 || (beat === 10 && heat > 0.75)) this.kick(at, 0.34 * level);
      if (beat === 4 || beat === 12) this.hit(at, 0.12, 0.11 * level, 'bandpass', 1700);
      if (beat % 2 === 0) this.hit(at, 0.035, 0.03 * level, 'highpass', 7000);
      if (bar % 4 === 3 && beat >= 12) this.kick(at, 0.18 * level, 190 - (beat - 12) * 24);
    }
    if (heat > 0.72 && beat % 4 === 0 && bar % 4 < 2) {
      const lead = theme.motif[((bar % 2) * 4 + beat / 4) % theme.motif.length]!;
      const f = hertz(this.note(lead, 2));
      this.tone('sawtooth', f, at, sixteenth * 3.6, 0.05, 1500, 0.02);
      this.tone('sawtooth', f * 0.5, at, sixteenth * 3.6, 0.045, 1100, 0.02);
    }
  }

  /** MIDI note of a scale degree, any number of octaves up. */
  private note(degree: number, octave: number): number {
    const { scale, root } = this.theme;
    const n = scale.length;
    return root + 12 * (octave + Math.floor(degree / n)) + scale[((degree % n) + n) % n]!;
  }

  private tone(type: OscillatorType, frequency: number, at: number, seconds: number, gain: number, cutoff: number, attack: number): void {
    const { context } = this;
    const osc = new OscillatorNode(context, { type, frequency });
    const filter = new BiquadFilterNode(context, { type: 'lowpass', frequency: cutoff, Q: 0.8 });
    const envelope = this.envelope(at, seconds, gain, attack);
    osc.connect(filter).connect(envelope).connect(this.out);
    osc.onended = () => envelope.disconnect();
    osc.start(at);
    osc.stop(at + seconds + 0.02);
  }

  private kick(at: number, gain: number, from = 130): void {
    const osc = new OscillatorNode(this.context, { type: 'sine' });
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(from * 0.32, at + 0.16);
    const envelope = this.envelope(at, 0.26, gain, 0.003);
    osc.connect(envelope).connect(this.out);
    osc.onended = () => envelope.disconnect();
    osc.start(at);
    osc.stop(at + 0.3);
  }

  private hit(at: number, seconds: number, gain: number, type: BiquadFilterType, frequency: number): void {
    const source = new AudioBufferSourceNode(this.context, { buffer: this.noise });
    const filter = new BiquadFilterNode(this.context, { type, frequency, Q: 0.9 });
    const envelope = this.envelope(at, seconds, gain, 0.002);
    source.connect(filter).connect(envelope).connect(this.out);
    source.onended = () => envelope.disconnect();
    source.start(at, this.rng.next() * 0.5, seconds + 0.02);
  }

  private envelope(at: number, seconds: number, gain: number, attack: number): GainNode {
    const node = new GainNode(this.context, { gain: 0 });
    node.gain.setValueAtTime(0, at);
    node.gain.linearRampToValueAtTime(gain, at + Math.min(attack, seconds * 0.5));
    node.gain.setTargetAtTime(0, at + seconds * 0.55, seconds * 0.14);
    return node;
  }
}
