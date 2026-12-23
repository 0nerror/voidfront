import { characters } from '@/data/registry';
import type { BarkKind, MissionDef } from '@/data/story';
import type { Craft } from '../combat/Craft';
import type { SimEvent } from '../combat/events';
import { Random } from '../core/random';

/** Least seconds between unprompted remarks. */
const CHATTER = 7;
/** Least seconds between two of the same kind, where once in a while is enough. */
const RARE: Partial<Record<BarkKind, number>> = { missile: 16, shields: 24, cover: 45, contact: 35, regroup: 40, large: 10 };
/** A commander waits this long, in case the story has something better to say. */
const PAUSE = 1.6;
/** Fighters this close are a fight; none within the second is a lull. Metres. */
const CONTACT = 1700;
const CLEAR = 3200;

type OrderKind = 'objective' | 'failed' | 'danger';

/**
 * Who says what, beyond what the story has written for them. Remarks come from what is happening,
 * nobody repeats themselves until they have run out of other things to say, and the story always
 * comes first. It has its own random numbers, so talk can never change the course of a battle.
 */
export class Dialogue {
  private readonly rng: Random;
  private readonly used = new Map<string, string[]>();
  private readonly last = new Map<BarkKind, number>();
  private readonly commander: string | null;
  private next = 12;
  private now = 0;
  private pending: { kind: OrderKind; at: number } | null = null;
  private engaged = false;
  private hunted = false;
  private shielded = true;
  private look = 0;

  constructor(def: MissionDef, private readonly absent: ReadonlySet<string>, private readonly player: Craft) {
    this.rng = new Random([...def.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7));
    const heard = [...def.briefing, ...def.beats.flatMap((b) => b.say)].map((l) => l.who);
    this.commander = heard.find((who) => !absent.has(who) && characters.has(who) && characters.get(who).orders) ?? null;
  }

  /** Lines the story has written. The dead, and those left behind, do not speak. */
  story(who: string, text: string, events: SimEvent[]): void {
    if (this.absent.has(who)) return;
    this.next = Math.max(this.next, this.now + 4);
    this.pending = null;
    events.push({ type: 'say', who, text });
  }

  /** An answer to the player. */
  answer(craft: Craft, kind: BarkKind, fallback: string, events: SimEvent[]): void {
    events.push({ type: 'say', who: craft.pilot ?? '', text: this.pick(craft, kind) ?? fallback });
  }

  /** Something this pilot may say, if it has been quiet. */
  remark(craft: Craft | undefined, kind: BarkKind, events: SimEvent[], urgent = false): boolean {
    if (!craft?.pilot || (this.now < this.next && !urgent)) return false;
    if (this.now - (this.last.get(kind) ?? -Infinity) < (RARE[kind] ?? 0)) return false;
    const text = this.pick(craft, kind);
    if (!text) return false;
    this.last.set(kind, this.now);
    this.next = this.now + CHATTER;
    events.push({ type: 'say', who: craft.pilot, text, idle: true, distress: kind === 'hurt' });
    return true;
  }

  /** The last thing said from a ship that is gone. */
  farewell(craft: Craft, events: SimEvent[]): void {
    this.next = Math.max(this.next, this.now + 4);
    events.push({ type: 'say', who: craft.pilot!, text: this.pick(craft, 'lost') ?? 'I am hit!', distress: true });
  }

  /** The commander remarks on how the mission is going, unless the story does so first. */
  order(kind: OrderKind): void {
    if (!this.commander) return;
    // Bad news replaces good
    if (!this.pending || kind !== 'objective') this.pending = { kind, at: this.now + PAUSE };
  }

  /** Watch the fight from the wing's side of the glass. */
  update(dt: number, time: number, wing: () => Craft[], crafts: readonly Craft[], events: SimEvent[]): void {
    this.now = time;
    const { player, pending } = this;
    if (pending && time >= pending.at) {
      this.pending = null;
      const lines = characters.get(this.commander!).orders![pending.kind];
      this.next = Math.max(this.next, time + 4);
      events.push({ type: 'say', who: this.commander!, text: this.fresh(`${this.commander}:${pending.kind}`, lines) });
    }
    this.look -= dt;
    if (this.look > 0 || !player.alive) return;
    this.look = 0.5;
    const hunted = player.threats.length > 0;
    if (hunted && !this.hunted) this.remark(this.someone(wing()), 'missile', events, true);
    this.hunted = hunted;
    const shielded = player.shield > 0 || player.def.durability.shield === 0;
    if (!shielded && this.shielded) this.remark(this.someone(wing()), 'shields', events, true);
    this.shielded = shielded;
    let nearest = Infinity;
    for (const c of crafts) if (c.alive && c.team === 'hostile' && c.def.class !== 'object') nearest = Math.min(nearest, c.flight.position.distanceTo(player.flight.position));
    if (!this.engaged && nearest < CONTACT) {
      this.engaged = true;
      this.remark(this.someone(wing()), 'contact', events, time > 6);
    } else if (this.engaged && nearest > CLEAR) {
      this.engaged = false;
      this.remark(this.someone(wing()), 'regroup', events);
    }
  }

  private someone(wing: Craft[]): Craft | undefined {
    const pilots = wing.filter((c) => c.pilot);
    return pilots.length > 0 ? this.rng.pick(pilots) : undefined;
  }

  private pick(craft: Craft, kind: BarkKind): string | null {
    const lines = craft.pilot ? characters.get(craft.pilot).barks?.[kind] : undefined;
    return lines ? this.fresh(`${craft.pilot}:${kind}`, lines) : null;
  }

  /** Goes through every line before any is heard again. */
  private fresh(key: string, lines: readonly string[]): string {
    let used = this.used.get(key) ?? [];
    if (used.length >= lines.length) used = lines.length > 1 ? [used.at(-1)!] : [];
    const text = this.rng.pick(lines.filter((l) => !used.includes(l)));
    this.used.set(key, [...used, text]);
    return text;
  }
}
