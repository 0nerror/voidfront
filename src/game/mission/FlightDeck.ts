import type { Craft } from '../combat/Craft';
import type { SimEvent } from '../combat/events';

/** Clear space between hull and hull at which deck crews can reach a fighter. */
const REACH = 160;
/** Seconds alongside before the work is done. */
const WORK = 3;
/** Seconds before the same crews can do it again. */
const TURNROUND = 60;
/** Share of the hull patched. */
const REPAIR = 0.35;

/** Rearms a fighter that keeps close to a friendly ship with a working hangar. */
export class FlightDeck {
  private alongside = 0;
  private ready = 0;
  private told = false;

  constructor(private readonly player: Craft) {}

  update(dt: number, time: number, carriers: readonly Craft[], events: SimEvent[]): void {
    const { player } = this;
    const open = player.alive && time >= this.ready ? carriers.filter((c) => c.alive && c.has('hangar')) : [];
    const spent = player.arms.missiles.length > 0 && player.arms.missiles.every((m) => m.ammo === 0);
    if (spent && !this.told && open.length > 0) {
      this.told = true;
      events.push({ type: 'deck', ship: open[0]! });
    }
    const host = this.wanting(spent) ? open.find((c) => c.flight.position.distanceTo(player.flight.position) < c.reach + REACH) : undefined;
    this.alongside = host ? this.alongside + dt : 0;
    if (!host || this.alongside < WORK) return;
    player.resupply(REPAIR);
    this.alongside = 0;
    this.ready = time + TURNROUND;
    this.told = false;
    events.push({ type: 'resupply', from: host });
  }

  /** The crews are not called out for a scratch. */
  private wanting(spent: boolean): boolean {
    const { player } = this;
    return spent || player.hull < player.def.durability.hull * 0.75 || player.arms.missiles.some((m) => m.ammo < m.capacity / 2);
  }
}
