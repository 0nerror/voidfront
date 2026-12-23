import { campaigns, factions, modules, ships, weapons } from '@/data/registry';
import type { ModuleSlot } from '@/data/economy';
import type { ShipDef } from '@/data/schemas';
import { activeShip, economy, rankOf, type Career } from './career';
import { fit, moduleFits, stockLoadout, swapModule, swapWeapon, weaponFits, type Loadout } from './fitting';

export interface Offer {
  price: number;
  /** Why it cannot be bought now, or null. */
  barred: string | null;
}

/** Who will sell to this pilot: their own side always, others once they are trusted. */
function terms(career: Career, price: number, rank: number, maker: string | undefined): Offer {
  const mine = campaigns.get(career.campaign).faction;
  const barred =
    rankOf(career).index < rank ? `Needs rank ${economy.ranks[rank]?.name ?? rank}`
    : maker && maker !== mine && (career.reputation[maker] ?? 0) < economy.foreignStanding ? `Needs ${economy.foreignStanding} standing with the ${factions.get(maker).name}`
    : career.credits < price ? `Needs ${(price - career.credits).toLocaleString('en')} more credits`
    : null;
  return { price, barred };
}

const count = (store: Record<string, number>, id: string, by: number): Record<string, number> => {
  const next = { ...store };
  const n = (next[id] ?? 0) + by;
  if (n > 0) next[id] = n;
  else delete next[id];
  return next;
};

// ------------------------------------------------------------------------ ships

export const shipsForSale = (): ShipDef[] => ships.all().filter((s) => s.market);

export const shipOffer = (career: Career, ship: ShipDef): Offer => terms(career, ship.market!.price, ship.market!.rank, ship.faction);

export function buyShip(career: Career, shipId: string): Career {
  const ship = ships.get(shipId);
  const offer = shipOffer(career, ship);
  if (offer.barred) throw new Error(offer.barred);
  const id = Math.max(...career.ships.map((s) => s.id)) + 1;
  return { ...career, credits: career.credits - offer.price, ships: [...career.ships, { id, ship: shipId, loadout: stockLoadout(ship) }], active: id };
}

export const resaleValue = (shipId: string): number => Math.round((ships.get(shipId).market?.price ?? 0) * economy.resale);

/** Sell a ship. What was bolted on beyond its own guns goes back to the store. */
export function sellShip(career: Career, id: number): Career {
  const owned = career.ships.find((s) => s.id === id);
  if (!owned || career.ships.length < 2) throw new Error('A pilot must keep one ship');
  const stock = stockLoadout(ships.get(owned.ship));
  let { weapons: guns, modules: boxes } = career.store;
  for (const kind of ['primary', 'secondary'] as const) {
    owned.loadout[kind].forEach((w, i) => {
      if (w !== stock[kind][i]) guns = count(guns, w, 1);
    });
  }
  for (const m of Object.values(owned.loadout.modules)) if (m) boxes = count(boxes, m, 1);
  const rest = career.ships.filter((s) => s.id !== id);
  return {
    ...career, ships: rest, store: { weapons: guns, modules: boxes }, credits: career.credits + resaleValue(owned.ship),
    active: career.active === id ? rest[0]!.id : career.active,
  };
}

// -------------------------------------------------------------------- equipment

const refit = (career: Career, loadout: Loadout, store: Career['store'], credits = career.credits): Career => {
  const current = activeShip(career);
  const { problems } = fit(ships.get(current.ship), loadout);
  if (problems.length > 0) throw new Error(problems[0]);
  return { ...career, credits, store, ships: career.ships.map((s) => (s.id === current.id ? { ...s, loadout } : s)) };
};

export function weaponOffer(career: Career, id: string): Offer {
  const w = weapons.get(id);
  const owned = (career.store.weapons[id] ?? 0) > 0;
  return owned ? { price: 0, barred: null } : terms(career, w.price ?? 0, w.rank, undefined);
}

/** Weapons that would go on a mount of the active ship. */
export const weaponsFor = (career: Career, kind: 'primary' | 'secondary', mount: number): string[] => {
  const ship = ships.get(activeShip(career).ship);
  return weapons.all().filter((w) => w.price !== undefined && weaponFits(w.id, ship, kind, mount)).map((w) => w.id);
};

/** Fit a weapon to the active ship, from the store if there is one there, otherwise by buying it. */
export function mountWeapon(career: Career, kind: 'primary' | 'secondary', mount: number, id: string): Career {
  const offer = weaponOffer(career, id);
  if (offer.barred) throw new Error(offer.barred);
  const { loadout, removed } = swapWeapon(activeShip(career).loadout, kind, mount, id);
  let guns = career.store.weapons;
  if (offer.price === 0) guns = count(guns, id, -1);
  return refit(career, loadout, { ...career.store, weapons: count(guns, removed, 1) }, career.credits - offer.price);
}

export function moduleOffer(career: Career, id: string): Offer {
  const m = modules.get(id);
  const owned = (career.store.modules[id] ?? 0) > 0;
  return owned ? { price: 0, barred: null } : terms(career, m.price, m.rank, m.maker);
}

export const modulesFor = (career: Career, slot: ModuleSlot): string[] => {
  const ship = ships.get(activeShip(career).ship);
  return modules.all().filter((m) => m.slot === slot && moduleFits(m, ship)).map((m) => m.id);
};

/** Fit a module to the active ship, or clear the slot. */
export function mountModule(career: Career, slot: ModuleSlot, id: string | null): Career {
  const offer = id ? moduleOffer(career, id) : { price: 0, barred: null };
  if (offer.barred) throw new Error(offer.barred);
  const { loadout, removed } = swapModule(activeShip(career).loadout, slot, id);
  let boxes = career.store.modules;
  if (id && offer.price === 0) boxes = count(boxes, id, -1);
  if (removed) boxes = count(boxes, removed, 1);
  return refit(career, loadout, { ...career.store, modules: boxes }, career.credits - offer.price);
}

/** What would happen, without doing it: null if it can be done. */
export function objection(change: () => Career): string | null {
  try {
    change();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
