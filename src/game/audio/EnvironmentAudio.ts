import { loops, places } from '@/data/sound';
import type { Disposable } from '../core/Disposer';
import { LoopVoice } from './LoopVoice';
import type { Mixer } from './Mixer';
import type { SampleBank } from './SampleBank';

/** The room the pilot is in, and the place the ship is in. Each fades as the other comes forward. */
export class EnvironmentAudio implements Disposable {
  private readonly voices = new Map<string, LoopVoice>();
  private place = 'hangar';
  private cockpit = 'cockpit-terran';

  constructor(private readonly mixer: Mixer, private readonly bank: SampleBank) {}

  static loopsFor(place: string, faction: string): string[] {
    return [places[place]?.loop ?? places.deep!.loop, room(faction)];
  }

  enter(place: string, faction: string): void {
    this.place = places[place] ? place : 'deep';
    this.cockpit = room(faction);
  }

  /** `aboard`: 1 in the cockpit view, less from outside, 0 when nobody is flying. `damage` flickers the hum. */
  update(aboard: number, world: number, systems = 1): void {
    const { loop, gain } = places[this.place]!;
    this.set(loop, gain * world);
    this.set(this.cockpit, aboard * systems, 0.9 + 0.1 * systems);
    for (const [id, v] of this.voices) if (id !== loop && id !== this.cockpit) v.set(0, 1, 19000, 0, 0.5);
  }

  dispose(): void {
    for (const v of this.voices.values()) v.dispose();
    this.voices.clear();
  }

  private set(id: string, gain: number, rate = 1): void {
    let v = this.voices.get(id);
    if (!v) this.voices.set(id, (v = new LoopVoice(this.mixer, this.bank, id, 'environment')));
    v.set(gain, rate, 19000, 0, 0.45);
  }
}

const room = (faction: string): string => (loops[`cockpit-${faction}`] ? `cockpit-${faction}` : 'cockpit-sylari');
