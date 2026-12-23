import { z } from 'zod';
import { modules, weapons } from '@/data/registry';
import { MODULE_SLOTS, type ModuleDef, type ModuleSlot } from '@/data/economy';
import type { MissileDef, ShipDef } from '@/data/schemas';

/** What is bolted to one ship: a weapon per mount, in the ship's own order, and a module per slot. */
export const loadoutSchema = z.object({
  primary: z.array(z.string()),
  secondary: z.array(z.string()),
  modules: z.partialRecord(z.enum(MODULE_SLOTS), z.string()),
});
export type Loadout = z.infer<typeof loadoutSchema>;

export interface Fitted {
  /** The ship as it will fly. */
  ship: ShipDef;
  power: { used: number; most: number };
  /** Why it cannot launch like this. Empty when it can. */
  problems: string[];
}

export const stockLoadout = (ship: ShipDef): Loadout => ({
  primary: ship.weapons?.primary.map((m) => m.weapon) ?? [],
  secondary: ship.weapons?.secondary.map((m) => m.weapon) ?? [],
  modules: {},
});

/** Rail space on a missile mount, in guided missiles. */
const railSpace = (ship: ShipDef, mount: number): number => {
  const m = ship.weapons!.secondary[mount]!;
  return m.ammo * (weapons.get(m.weapon) as MissileDef).bulk;
};

export const moduleFits = (module: ModuleDef, ship: ShipDef): boolean => module.classes.length === 0 || module.classes.includes(ship.class);

export function weaponFits(id: string, ship: ShipDef, kind: 'primary' | 'secondary', mount: number): boolean {
  const weapon = weapons.get(id);
  const place = ship.weapons?.[kind][mount];
  return place !== undefined && weapon.kind === (kind === 'primary' ? 'gun' : 'missile') && weapon.size <= place.size;
}

/** Apply a loadout to a ship's definition. Nothing else in the game knows about modules. */
export function fit(base: ShipDef, loadout: Loadout): Fitted {
  const problems: string[] = [];
  const fitted = MODULE_SLOTS.flatMap((slot) => {
    const id = loadout.modules[slot];
    if (!id) return [];
    const module = modules.get(id);
    if (module.slot !== slot || !moduleFits(module, base)) problems.push(`${module.name} does not fit a ${base.name}`);
    return [module];
  });
  const k = (name: keyof ModuleDef['scale']): number => fitted.reduce((n, m) => n * (1 + (m.scale[name] ?? 0)), 1);
  const plus = (name: keyof ModuleDef['add']): number => fitted.reduce((n, m) => n + (m.add[name] ?? 0), 0);
  const most = base.power + plus('power');
  const used = fitted.reduce((n, m) => n + m.power, 0);
  if (used > most) problems.push(`Needs ${used} power, has ${most}`);

  const { flight, durability } = base;
  const mass = flight.mass + fitted.reduce((n, m) => n + m.mass, 0);
  const heavier = mass / flight.mass;
  const armament = base.weapons;
  const mounts = <K extends 'primary' | 'secondary'>(kind: K): string[] =>
    (armament?.[kind] ?? []).map((m, i) => {
      const id = loadout[kind][i] ?? m.weapon;
      if (!weaponFits(id, base, kind, i)) problems.push(`${weapons.get(id).name} does not fit mount ${i + 1}`);
      return id;
    });
  const guns = mounts('primary');
  const rails = mounts('secondary');
  const scaled = (v: readonly [number, number, number], f: number): [number, number, number] => [v[0] * f, v[1] * f, v[2] * f];

  const ship: ShipDef = {
    ...base,
    flight: {
      ...flight,
      mass,
      maxSpeed: flight.maxSpeed * k('maxSpeed'),
      mainThrust: flight.mainThrust * k('thrust'),
      retroThrust: flight.retroThrust * k('thrust'),
      lateralThrust: flight.lateralThrust * k('thrust'),
      rotationalInertia: scaled(flight.rotationalInertia, heavier),
      torque: scaled(flight.torque, k('turn')),
      turnRateDeg: scaled(flight.turnRateDeg, k('turn')),
      boost: { ...flight.boost, seconds: flight.boost.seconds * k('boostSeconds') },
    },
    durability: {
      hull: durability.hull * k('hull'), shield: durability.shield * k('shield'),
      shieldRecharge: durability.shieldRecharge * k('shieldRecharge'), shieldDelay: durability.shieldDelay * k('shieldDelay'),
    },
    signature: base.signature * k('signature'),
    radar: base.radar * k('radar'),
    jamming: Math.min(0.9, base.jamming + plus('jamming')),
    deflect: Math.min(0.6, base.deflect + plus('deflect')),
    power: most,
    drive: fitted.find((m) => m.drive)?.drive ?? base.drive,
  };
  if (armament) {
    ship.weapons = {
      capacitor: armament.capacitor * k('capacitor'),
      recharge: armament.recharge * k('recharge'),
      decoys: armament.decoys + plus('decoys'),
      tuning: { lockRange: k('lockRange'), lockSpeed: k('lockSpeed'), gimbal: k('gimbal'), spread: k('spread') },
      primary: armament.primary.map((m, i) => ({ ...m, weapon: guns[i]! })),
      secondary: armament.secondary.map((m, i) => ({
        ...m, weapon: rails[i]!,
        ammo: Math.max(1, Math.floor((railSpace(base, i) * k('ammo')) / ((weapons.get(rails[i]!) as MissileDef).bulk ?? 1))),
      })),
    };
  }
  return { ship, power: { used, most }, problems };
}

/** The loadout with one thing changed, and whatever came off. */
export function swapWeapon(loadout: Loadout, kind: 'primary' | 'secondary', mount: number, id: string): { loadout: Loadout; removed: string } {
  const list = [...loadout[kind]];
  const removed = list[mount]!;
  list[mount] = id;
  return { loadout: { ...loadout, [kind]: list }, removed };
}

export function swapModule(loadout: Loadout, slot: ModuleSlot, id: string | null): { loadout: Loadout; removed: string | null } {
  const next = { ...loadout.modules };
  const removed = next[slot] ?? null;
  if (id) next[slot] = id;
  else delete next[slot];
  return { loadout: { ...loadout, modules: next }, removed };
}
