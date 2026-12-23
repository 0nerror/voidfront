import type { Vector3 } from 'three';
import { bank as bankData, cues } from '@/data/sound';
import type { Mixer } from './Mixer';
import type { SampleBank } from './SampleBank';
import { Spatial } from './Spatial';
import type { Voices } from './Voices';

export interface CueOptions {
  gain?: number;
  pan?: number;
  /** On top of the cue's own random pitch. */
  rate?: number;
  /** Keeps the spacing of, say, the player's guns apart from everyone else's. */
  side?: string;
  delay?: number;
}

/** Plays named cues from data/audio/cues.json: which bus, how loud, how often, and never the same take twice running. */
export class CuePlayer {
  private readonly last = new Map<string, number>();
  private readonly takes = new Map<string, number>();
  /** How often each cue has played. For tests and the sound room. */
  readonly counts = new Map<string, number>();

  constructor(readonly mixer: Mixer, private readonly bank: SampleBank, private readonly voices: Voices, readonly spatial: Spatial) {}

  /** In the pilot's head, or attached to the ship: no distance. */
  play(id: string, { gain = 1, pan = 0, rate = 1, side = '', delay = 0 }: CueOptions = {}): boolean {
    return this.sound(id, gain, pan, rate, undefined, side, delay);
  }

  /** Somewhere in the world. */
  at(id: string, where: Vector3, { gain = 1, rate = 1, side = 'world', delay = 0 }: CueOptions = {}): boolean {
    const cue = cues[id];
    if (!cue) return false;
    const placed = this.spatial.place(where, cue.reach);
    return this.sound(id, gain * placed.gain, placed.pan, rate, placed.cutoff, side, delay);
  }

  private sound(id: string, gain: number, pan: number, rate: number, cutoff: number | undefined, side: string, delay: number): boolean {
    const cue = cues[id];
    if (!cue || gain * cue.gain < 0.004) return false;
    const { now } = this.mixer;
    const key = `${id}:${side}`;
    // Rapid fire: let the attack of the last one be heard before the next begins
    if (now - (this.last.get(key) ?? -Infinity) < cue.spacing) return false;
    const count = bankData[id]?.takes.length ?? 0;
    if (count === 0) return false;
    const before = this.takes.get(id) ?? -1;
    const take = count === 1 ? 0 : (before + 1 + Math.floor(Math.random() * (count - 1))) % count;
    const slice = this.bank.effect(id, take);
    if (!slice) return false;
    const pitch = rate * (1 + (Math.random() * 2 - 1) * cue.jitter);
    const level = gain * cue.gain * (cue.jitter > 0 ? 0.9 + Math.random() * 0.2 : 1);
    if (!this.voices.play(slice, cue.bus, { gain: level, pan, rate: pitch, ...(cutoff !== undefined && { cutoff }), priority: cue.priority, delay })) return false;
    this.last.set(key, now);
    this.takes.set(id, take);
    this.counts.set(id, (this.counts.get(id) ?? 0) + 1);
    if (cue.duck) this.mixer.duck(cue.duck, Math.min(1.4, 0.25 + slice.seconds * 0.2), Math.min(1, gain));
    return true;
  }
}
