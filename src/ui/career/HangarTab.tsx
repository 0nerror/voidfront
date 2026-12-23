import { useEffect, useState } from 'react';
import { MODULE_SLOTS, type ModuleSlot } from '@/data/economy';
import { factions, modules, ships, weapons } from '@/data/registry';
import type { GunDef, MissileDef, ShipDef } from '@/data/schemas';
import { activeShip, type Career } from '@/game/career/career';
import { fit, stockLoadout } from '@/game/career/fitting';
import {
  buyShip, moduleOffer, modulesFor, mountModule, mountWeapon, objection, resaleValue, sellShip, shipOffer, shipsForSale, weaponOffer, weaponsFor,
} from '@/game/career/market';
import type { FlightGame } from '@/game/flight/FlightGame';
import { useCareer } from '@/stores/careerStore';
import { ShipStats } from './ShipStats';

type Mount = { kind: 'primary' | 'secondary'; index: number } | { kind: 'module'; slot: ModuleSlot };
const fitted = (career: Career): ShipDef => {
  const s = activeShip(career);
  return fit(ships.get(s.ship), s.loadout).ship;
};
export const className = (ship: ShipDef): string => ship.class.replaceAll('-', ' ').replace('ew ', 'electronic warfare ');

/** Money changes hands with a sound; anything refused says why. */
function useTrade(game: FlightGame): (change: (career: Career) => Career) => void {
  const commit = useCareer((s) => s.commit);
  return (change) => {
    const { career } = useCareer.getState();
    if (!career) return;
    const next = change(career);
    game.audio.ui(next.credits === career.credits ? 'click' : 'buy');
    void commit(next);
  };
}

export function HangarTab({ game }: { game: FlightGame }) {
  const [view, setView] = useState<'fit' | 'yard'>('fit');
  return (
    <section className="slab hangar">
      <div className="tabs" role="group" aria-label="Hangar">
        <button aria-pressed={view === 'fit'} onClick={() => setView('fit')}>
          My ships
        </button>
        <button aria-pressed={view === 'yard'} onClick={() => setView('yard')}>
          Buy a ship
        </button>
      </div>
      {view === 'fit' ? <Workshop game={game} /> : <Yard game={game} onBought={() => setView('fit')} />}
    </section>
  );
}

function Workshop({ game }: { game: FlightGame }) {
  const career = useCareer((s) => s.career)!;
  const trade = useTrade(game);
  const [open, setOpen] = useState<Mount | null>(null);
  const [selling, setSelling] = useState(false);
  const owned = activeShip(career);
  const base = ships.get(owned.ship);
  const { ship, power } = fit(base, owned.loadout);
  useEffect(() => {
    setOpen(null);
    setSelling(false);
  }, [owned.id]);
  const toggle = (m: Mount) => setOpen((o) => (JSON.stringify(o) === JSON.stringify(m) ? null : m));
  const isOpen = (m: Mount) => JSON.stringify(open) === JSON.stringify(m);

  return (
    <>
      {career.ships.length > 1 && (
        <div className="picks">
          {career.ships.map((s) => (
            <button key={s.id} aria-pressed={s.id === owned.id} onClick={() => trade((c) => ({ ...c, active: s.id }))}>
              {ships.get(s.ship).name}
            </button>
          ))}
        </div>
      )}
      <h2>{base.name}</h2>
      <p className="role">
        {className(base)}, {factions.get(base.faction).name}
      </p>
      <ShipStats ship={ship} before={fit(base, stockLoadout(base)).ship} />
      <p className="power">
        Power {power.used} of {power.most}
        <i>
          <i style={{ width: `${(power.used / power.most) * 100}%` }} />
        </i>
      </p>
      <h3>Weapons</h3>
      <ul className="mounts">
        {(['primary', 'secondary'] as const).flatMap((kind) =>
          (base.weapons?.[kind] ?? []).map((m, index) => {
            const mount: Mount = { kind, index };
            const ammo = kind === 'secondary' ? ship.weapons!.secondary[index]!.ammo : 0;
            return (
              <li key={`${kind}${index}`}>
                <button aria-expanded={isOpen(mount)} onClick={() => toggle(mount)}>
                  <span>
                    {kind === 'primary' ? 'Guns' : 'Missiles'}, size {m.size}
                  </span>
                  <b>
                    {ammo ? `${ammo} × ` : `${m.hardpoints.length} × `}
                    {weapons.get(owned.loadout[kind][index] ?? m.weapon).name}
                  </b>
                </button>
                {isOpen(mount) && <WeaponShelf career={career} kind={kind} index={index} trade={trade} />}
              </li>
            );
          }),
        )}
      </ul>
      <h3>Systems</h3>
      <ul className="mounts">
        {MODULE_SLOTS.map((slot) => {
          const mount: Mount = { kind: 'module', slot };
          const id = owned.loadout.modules[slot];
          return (
            <li key={slot}>
              <button aria-expanded={isOpen(mount)} onClick={() => toggle(mount)}>
                <span>{slot}</span>
                <b>{id ? modules.get(id).name : 'Standard'}</b>
              </button>
              {isOpen(mount) && <ModuleShelf career={career} slot={slot} trade={trade} />}
            </li>
          );
        })}
      </ul>
      {career.ships.length > 1 && (
        <button onBlur={() => setSelling(false)} onClick={() => (selling ? trade((c) => sellShip(c, owned.id)) : setSelling(true))}>
          {selling ? `Really sell the ${base.name}` : `Sell for ${resaleValue(owned.ship).toLocaleString('en')} credits`}
        </button>
      )}
    </>
  );
}

const price = (n: number): string => (n === 0 ? 'In store, fit it' : `Buy for ${n.toLocaleString('en')}`);

function gunLine(w: GunDef): string {
  const parts = [`${Math.round(w.damage * w.shotsPerSecond)} damage/s`, `${w.range} m`, `${Math.round(w.energy * w.shotsPerSecond)} energy/s`];
  if (w.disrupt > 0) parts.push('disrupts');
  return parts.join(', ');
}
function missileLine(w: MissileDef): string {
  const parts = [`${w.damage} damage`, w.guidance === 'seeking' ? `locks at ${w.lockRange} m` : 'unguided', `takes ${w.bulk} space`];
  if (w.targets !== 'any') parts.push(w.targets === 'capital' ? 'large ships only' : 'fighters only');
  if (w.disrupt > 0) parts.push('disrupts');
  return parts.join(', ');
}

type Trade = (change: (career: Career) => Career) => void;

function WeaponShelf({ career, kind, index, trade }: { career: Career; kind: 'primary' | 'secondary'; index: number; trade: Trade }) {
  const current = activeShip(career).loadout[kind][index];
  return (
    <ul className="shelf">
      {weaponsFor(career, kind, index).map((id) => {
        const w = weapons.get(id);
        const offer = weaponOffer(career, id);
        const change = (c: Career) => mountWeapon(c, kind, index, id);
        const barred = offer.barred ?? objection(() => change(career));
        return (
          <li key={id}>
            <div>
              <b>{w.name}</b>
              <small>{w.kind === 'gun' ? gunLine(w) : missileLine(w)}</small>
              <p>{w.description}</p>
            </div>
            {id === current ? <em>Fitted</em> : <button disabled={barred !== null} onClick={() => trade(change)}>{barred ?? price(offer.price)}</button>}
          </li>
        );
      })}
    </ul>
  );
}

const WORDS: Record<string, string> = {
  hull: 'hull', shield: 'shield', shieldRecharge: 'shield recharge', shieldDelay: 'recharge delay', thrust: 'thrust', maxSpeed: 'top speed', turn: 'turning',
  boostSeconds: 'boost', capacitor: 'energy store', recharge: 'energy recharge', lockRange: 'lock range', lockSpeed: 'lock speed', radar: 'radar range',
  signature: 'radar signature', gimbal: 'gun tracking', spread: 'gun scatter', ammo: 'missile space',
};

function moduleLine(id: string): string {
  const m = modules.get(id);
  const parts = Object.entries(m.scale).map(([k, v]) => `${v! > 0 ? '+' : '−'}${Math.round(Math.abs(v!) * 100)}% ${WORDS[k]}`);
  if (m.add.decoys) parts.push(`+${m.add.decoys} flares`);
  if (m.add.power) parts.push(`+${m.add.power} power`);
  if (m.add.deflect) parts.push(`turns aside ${Math.round(m.add.deflect * 100)}% of hull damage`);
  if (m.add.jamming) parts.push(`${Math.round(m.add.jamming * 100)}% jamming`);
  if (m.power > 0) parts.push(`uses ${m.power} power`);
  if (m.mass > 0) parts.push(`${m.mass} t`);
  return parts.join(', ');
}

function ModuleShelf({ career, slot, trade }: { career: Career; slot: ModuleSlot; trade: Trade }) {
  const current = activeShip(career).loadout.modules[slot];
  return (
    <ul className="shelf">
      {current && (
        <li>
          <div>
            <b>Standard</b>
            <small>Take out what is fitted and keep it in store</small>
          </div>
          <button onClick={() => trade((c) => mountModule(c, slot, null))}>Remove</button>
        </li>
      )}
      {modulesFor(career, slot).map((id) => {
        const m = modules.get(id);
        const offer = moduleOffer(career, id);
        const change = (c: Career) => mountModule(c, slot, id);
        const barred = offer.barred ?? objection(() => change(career));
        return (
          <li key={id}>
            <div>
              <b>{m.name}</b>
              <small>{moduleLine(id)}</small>
              <p>{m.description}</p>
            </div>
            {id === current ? <em>Fitted</em> : <button disabled={barred !== null} onClick={() => trade(change)}>{barred ?? price(offer.price)}</button>}
          </li>
        );
      })}
    </ul>
  );
}

function Yard({ game, onBought }: { game: FlightGame; onBought(): void }) {
  const career = useCareer((s) => s.career)!;
  const trade = useTrade(game);
  const mine = fitted(career);
  const order = Object.fromEntries(factions.all().map((f, i) => [f.id, f.id === mine.faction ? -1 : i]));
  const list = shipsForSale().sort((a, b) => order[a.faction]! - order[b.faction]! || a.market!.price - b.market!.price);
  const [chosen, setChosen] = useState(list[0]!.id);
  const ship = ships.get(chosen);
  const offer = shipOffer(career, ship);
  useEffect(() => {
    void game.display(ship);
    return () => void game.display(fitted(useCareer.getState().career!));
  }, [game, ship]);
  return (
    <>
      <ul className="yard">
        {list.map((s) => (
          <li key={s.id}>
            <button aria-pressed={s.id === chosen} onClick={() => setChosen(s.id)}>
              <i style={{ background: factions.get(s.faction).livery.slots.secondary.base }} />
              <b>{s.name}</b>
              <span>{className(s)}</span>
              <em>{s.market!.price.toLocaleString('en')}</em>
            </button>
          </li>
        ))}
      </ul>
      <h2>{ship.name}</h2>
      <p>{ship.description}</p>
      <ShipStats ship={fit(ship, stockLoadout(ship)).ship} before={mine} />
      <p className="note">Compared with your {mine.name}.</p>
      <button
        className="primary"
        disabled={offer.barred !== null}
        onClick={() => {
          trade((c) => buyShip(c, chosen));
          onBought();
        }}
      >
        {offer.barred ?? `Buy for ${offer.price.toLocaleString('en')} credits`}
      </button>
    </>
  );
}
