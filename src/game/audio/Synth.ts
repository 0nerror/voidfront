import type { SoundDef, ThemeDef } from '@/data/schemas';
import type { Disposable } from '../core/Disposer';
import { Music } from './Music';

const MAX_VOICES = 40;
/** Part of each layer played at full level before it decays. */
const HOLD = 0.2;

/**
 * Plays layered synthesised sounds. Browsers only allow audio after a click or key press,
 * so the context is made by `unlock`, and everything before that is silently skipped.
 */
export class Synth implements Disposable {
  private context: AudioContext | null = null;
  private master!: GainNode;
  private limiter!: DynamicsCompressorNode;
  private noise!: AudioBuffer;
  private voices = 0;
  private volume = 0.7;
  private muted = false;
  private readonly lastPlayed = new Map<SoundDef, number>();

  /** Call from a user gesture. Safe to call again. */
  unlock(): void {
    if (!this.context) {
      if (typeof AudioContext === 'undefined') return;
      const context = (this.context = new AudioContext());
      const limiter = (this.limiter = new DynamicsCompressorNode(context, { threshold: -14, knee: 10, ratio: 8, attack: 0.003, release: 0.2 }));
      this.master = new GainNode(context, { gain: this.target });
      this.master.connect(limiter).connect(context.destination);
      this.noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    void this.context.resume().catch(() => undefined);
    this.applyVolume();
  }

  set level(volume: number) {
    this.volume = volume;
    this.applyVolume();
  }

  /** Music that shares this context but not its pause. Null until audio is unlocked. */
  score(theme: ThemeDef): Music | null {
    return this.context ? new Music(this.context, this.limiter, this.noise, theme) : null;
  }

  /** Fade everything out, for pausing. */
  set silent(on: boolean) {
    this.muted = on;
    this.applyVolume();
  }

  /** `pan` -1..1, `gain` 0..1. `menu` sounds are heard even while the game is paused. */
  play(sound: SoundDef, gain = 1, pan = 0, pitch = 1, menu = false): void {
    const { context } = this;
    if (!context || context.state !== 'running' || (this.muted && !menu) || this.volume === 0 || gain < 0.01 || this.voices >= MAX_VOICES) return;
    const now = context.currentTime;
    if (now - (this.lastPlayed.get(sound) ?? -1) < sound.spacing) return;
    this.lastPlayed.set(sound, now);
    const out = new StereoPannerNode(context, { pan });
    if (menu) out.connect(new GainNode(context, { gain: this.volume ** 1.6 })).connect(this.limiter);
    else out.connect(this.master);
    let pending = sound.layers.length;
    for (const layer of sound.layers) {
      const start = now + (layer.delay ?? 0);
      const end = start + layer.seconds;
      const attack = Math.min(layer.attack ?? 0.003, layer.seconds / 2);
      const envelope = new GainNode(context, { gain: 0 });
      envelope.gain.setValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(layer.gain * gain, start + attack);
      envelope.gain.setValueAtTime(layer.gain * gain, start + attack + (layer.seconds - attack) * HOLD);
      envelope.gain.exponentialRampToValueAtTime(0.0005, end);
      let source: AudioScheduledSourceNode;
      if (layer.wave === 'noise') {
        source = new AudioBufferSourceNode(context, { buffer: this.noise, loop: true });
      } else {
        const tone = new OscillatorNode(context, { type: layer.wave });
        tone.frequency.setValueAtTime(Math.max(1, layer.from * pitch), start);
        tone.frequency.exponentialRampToValueAtTime(Math.max(1, layer.to * pitch), end);
        source = tone;
      }
      let tail: AudioNode = source;
      if (layer.filter) {
        const { type, from, to, q } = layer.filter;
        const filter = new BiquadFilterNode(context, { type, Q: q });
        filter.frequency.setValueAtTime(from, start);
        filter.frequency.exponentialRampToValueAtTime(to, end);
        tail = tail.connect(filter);
      }
      tail.connect(envelope).connect(out);
      this.voices++;
      source.onended = () => {
        this.voices--;
        envelope.disconnect();
        if (--pending === 0) out.disconnect();
      };
      source.start(start);
      source.stop(end + 0.02);
    }
  }

  /** A continuous engine: low saw and filtered noise. Returns null until audio is unlocked. */
  engine(): EngineVoice | null {
    return this.context ? new EngineVoice(this.context, this.master, this.noise) : null;
  }

  dispose(): void {
    void this.context?.close().catch(() => undefined);
    this.context = null;
  }

  private get target(): number {
    return this.muted ? 0 : this.volume ** 1.6;
  }

  private applyVolume(): void {
    if (!this.context) return;
    this.master.gain.setTargetAtTime(this.target, this.context.currentTime, 0.05);
  }
}

export class EngineVoice {
  private readonly tone: OscillatorNode;
  private readonly rumble: BiquadFilterNode;
  private readonly gain: GainNode;
  private readonly hiss: GainNode;
  private readonly source: AudioBufferSourceNode;

  constructor(private readonly context: AudioContext, out: AudioNode, noise: AudioBuffer) {
    this.gain = new GainNode(context, { gain: 0 });
    this.hiss = new GainNode(context, { gain: 0 });
    this.tone = new OscillatorNode(context, { type: 'sawtooth', frequency: 48 });
    this.rumble = new BiquadFilterNode(context, { type: 'lowpass', frequency: 160, Q: 1 });
    this.source = new AudioBufferSourceNode(context, { buffer: noise, loop: true });
    const body = new BiquadFilterNode(context, { type: 'lowpass', frequency: 220 });
    this.tone.connect(body).connect(this.gain).connect(out);
    this.source.connect(this.rumble).connect(this.hiss).connect(out);
    this.tone.start();
    this.source.start();
  }

  /** `thrust` and `boost` 0..1; zero both to fade out. */
  set(thrust: number, boost: number, running: boolean): void {
    const t = this.context.currentTime;
    const on = running ? 1 : 0;
    this.tone.frequency.setTargetAtTime(44 + thrust * 26 + boost * 34, t, 0.12);
    this.rumble.frequency.setTargetAtTime(150 + thrust * 420 + boost * 1500, t, 0.1);
    this.gain.gain.setTargetAtTime(on * (0.02 + thrust * 0.025), t, 0.1);
    this.hiss.gain.setTargetAtTime(on * (0.012 + thrust * 0.025 + boost * 0.05), t, 0.1);
  }
}
