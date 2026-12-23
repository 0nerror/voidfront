import { enemyVoices, type EnemyVoice } from '@/data/sound';
import type { Craft } from '../combat/Craft';
import type { SimEvent } from '../combat/events';
import type { Speech } from './Comms';

/** Least seconds between two things overheard from the enemy. */
const QUIET = 13;

type Kind = 'attack' | 'hurt' | 'lost' | 'kill';

/**
 * What the enemy says to each other, picked up on the player's set. It is only colour, so it lives
 * here and not in the simulation, and it never talks over anyone who matters.
 */
export class Chatter {
  private next = 6;
  private readonly recent: string[] = [];

  constructor(private readonly say: (speech: Speech) => void, private readonly random: () => number = Math.random) {}

  reset(): void {
    this.next = 6;
  }

  react(e: SimEvent, player: Craft, time: number): void {
    if (e.type === 'arrived' && e.craft.team === 'hostile') this.speak(e.craft, 'attack', 0.8, time);
    else if (e.type === 'wave') this.next = Math.min(this.next, time + 2);
    else if (e.type === 'shot' && e.craft.team === 'hostile' && e.craft.target === player) this.speak(e.craft, 'attack', 0.02, time);
    else if (e.type === 'hit' && e.craft.team === 'hostile' && !e.shielded && e.craft.hull < e.craft.def.durability.hull * 0.5) this.speak(e.craft, 'hurt', 0.12, time);
    else if (e.type === 'destroyed') {
      if (e.craft.team === 'hostile') this.speak(e.craft, 'lost', 0.4, time);
      else if (e.by?.team === 'hostile' && e.craft.team === 'friendly') this.speak(e.by, 'kill', 0.7, time);
    }
  }

  private speak(craft: Craft, kind: Kind, chance: number, time: number): void {
    if (time < this.next || craft.large || craft.pilot || craft.def.class === 'object' || this.random() > chance) return;
    const voice: EnemyVoice | undefined = enemyVoices.get(craft.def.faction);
    if (!voice) return;
    const fresh = voice[kind].filter((l) => !this.recent.includes(l));
    const text = fresh[Math.floor(this.random() * fresh.length)];
    if (!text) return;
    this.recent.push(text);
    if (this.recent.length > 4) this.recent.shift();
    this.next = time + QUIET;
    this.say({ who: '', name: voice.callsign, voice: `enemy-${voice.id}`, text, weight: 'chatter', set: 'enemy', distress: kind === 'lost' || kind === 'hurt' });
  }
}
