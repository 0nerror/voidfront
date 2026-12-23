import type { Vector3 } from 'three';
import type { ShipClass } from '@/data/schemas';
import { clamp } from '../core/math';
import type { CuePlayer } from './CuePlayer';

/** How each kind of ship dies. */
export const DEATHS: Record<ShipClass, string> = {
  'light-interceptor': 'explosion-fighter',
  'multirole-fighter': 'explosion-fighter',
  'ew-fighter': 'explosion-fighter',
  experimental: 'explosion-heavy',
  'heavy-fighter': 'explosion-heavy',
  bomber: 'explosion-bomber',
  gunship: 'explosion-gunship',
  transport: 'explosion-corvette',
  corvette: 'explosion-corvette',
  frigate: 'explosion-frigate',
  destroyer: 'explosion-cruiser',
  cruiser: 'explosion-cruiser',
  battleship: 'explosion-battleship',
  carrier: 'explosion-battleship',
  station: 'explosion-battleship',
  object: 'explosion-secondary',
};
/** Size is heard as depth, and depth as slowness. */
const PITCH: Partial<Record<ShipClass, number>> = { 'light-interceptor': 1.16, 'multirole-fighter': 1.1, 'ew-fighter': 1.12, frigate: 0.95, destroyer: 0.95, cruiser: 0.9, battleship: 0.84, carrier: 0.8, station: 0.76 };
/** Hits that do at least this much are heavy. */
const HEAVY = 40;

/** Metal, shields, and the end of ships. */
export class DamageAudio {
  constructor(private readonly cues: CuePlayer) {}

  /** The player is hit. `shield` is what is left of it, 0..1: the thinner it is, the shriller. */
  struck(damage: number, shielded: boolean, shield: number, from: Vector3): void {
    const pan = this.cues.spatial.place(from, 100).pan;
    const heavy = damage >= HEAVY;
    if (shielded) {
      this.cues.play(heavy ? 'shield-hit-heavy' : 'shield-hit', { pan, rate: 1.22 - 0.28 * shield, gain: 1.15 - 0.2 * shield, side: 'own' });
      return;
    }
    this.cues.play(heavy ? 'hull-hit-heavy' : 'hull-hit', { pan, gain: 1.1, side: 'own' });
    if (heavy || Math.random() < 0.16) this.cues.play('pierce', { pan: pan * 0.6, gain: heavy ? 1 : 0.7, side: 'own', delay: 0.03 });
  }

  /** Someone else is hit. */
  landed(damage: number, shielded: boolean, at: Vector3, large: boolean): void {
    const heavy = damage >= HEAVY;
    this.cues.at(shielded ? (heavy ? 'shield-hit-heavy' : 'shield-hit') : heavy ? 'hull-hit-heavy' : 'hull-hit', at, { gain: 0.85, rate: large ? 0.78 : 1 });
  }

  impact(speed: number, at: Vector3, own: boolean): void {
    const cue = speed > 22 ? 'collision' : 'scrape';
    const gain = clamp(speed / 45, 0.35, 1.1);
    if (own) this.cues.play(cue, { gain, side: 'own', pan: this.cues.spatial.place(at, 100).pan * 0.7 });
    else this.cues.at(cue, at, { gain });
  }

  /** Fighters pop. Large ships take their time, and are felt before they are finished. */
  destroyed(shipClass: ShipClass, at: Vector3, own = false): void {
    const cue = DEATHS[shipClass];
    const rate = PITCH[shipClass] ?? 1;
    if (own) this.cues.play(cue, { gain: 1.15, rate, side: 'own' });
    else this.cues.at(cue, at, { rate, delay: Math.min(0.3, this.cues.spatial.place(at, 100).distance / 6000) });
  }

  /** A turret or a system shot off a large ship. */
  part(at: Vector3, turret: boolean): void {
    this.cues.at('explosion-part', at, { gain: turret ? 0.75 : 1.1, rate: turret ? 1.15 : 0.88 });
    if (!turret) this.cues.at('explosion-secondary', at, { delay: 0.7, side: 'after' });
  }
}
