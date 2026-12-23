import type { Vector3 } from 'three';
import { engineSounds, type Bus } from '@/data/sound';
import type { Disposable } from '../core/Disposer';
import { LoopVoice } from './LoopVoice';
import type { Mixer } from './Mixer';
import type { SampleBank } from './SampleBank';
import type { Spatial } from './Spatial';

/** Something that makes a steady noise somewhere else: another ship, or a missile. */
export interface Source {
  /** Tells one from another between frames. */
  key: object;
  loop: string;
  position: Vector3;
  velocity: Vector3;
  gain: number;
  rate: number;
  /** Metres at half level. */
  reach: number;
}

/** A few looping voices, given each frame to whatever is loudest at the ear. */
export class Traffic implements Disposable {
  private readonly held = new Map<object, LoopVoice>();
  private readonly fading: LoopVoice[] = [];
  private readonly heard: Array<{ source: Source; gain: number }> = [];

  constructor(private readonly mixer: Mixer, private readonly bank: SampleBank, private readonly spatial: Spatial, private readonly bus: Bus, private readonly most: number) {}

  get count(): number {
    return this.held.size;
  }

  update(sources: Iterable<Source>): void {
    const { heard, held, spatial } = this;
    heard.length = 0;
    for (const source of sources) {
      const gain = source.gain * spatial.place(source.position, source.reach).gain;
      // Whoever already has a voice keeps it unless clearly beaten, so voices do not swap to and fro
      if (gain > 0.012) heard.push({ source, gain: gain * (held.has(source.key) ? 1.25 : 1) });
    }
    heard.sort((a, b) => b.gain - a.gain);
    heard.length = Math.min(heard.length, this.most);
    for (const [key, voice] of held) {
      if (heard.some((h) => h.source.key === key && h.source.loop === voice.id)) continue;
      held.delete(key);
      this.fading.push(voice);
    }
    for (const { source } of heard) {
      let voice = held.get(source.key);
      if (!voice) held.set(source.key, (voice = new LoopVoice(this.mixer, this.bank, source.loop, this.bus)));
      const { gain, pan, cutoff } = spatial.place(source.position, source.reach);
      voice.set(source.gain * gain, source.rate * spatial.doppler(source.position, source.velocity), cutoff, pan, 0.04);
    }
    for (let i = this.fading.length - 1; i >= 0; i--) {
      const voice = this.fading[i]!;
      voice.set(0, 1, 1000, 0, 0.08);
      if (voice.active) continue;
      voice.dispose();
      this.fading.splice(i, 1);
    }
  }

  dispose(): void {
    for (const v of [...this.held.values(), ...this.fading]) v.dispose();
    this.held.clear();
    this.fading.length = 0;
  }
}

/** The loop and character of another ship's engines. */
export function engineOf(faction: string, large: boolean): { loop: string; reach: number; gain: number } {
  if (large) return { loop: 'capital', reach: 520, gain: 0.85 };
  return { loop: engineSounds.factions[faction]?.burn ?? 'terran-burn', reach: 70, gain: 0.95 };
}
