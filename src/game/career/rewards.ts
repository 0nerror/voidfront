import { characters, missions } from '@/data/registry';
import { SHIP_CLASSES, type ShipClass } from '@/data/schemas';
import type { Random } from '../core/random';
import type { MissionResult } from '../mission/Mission';
import { economy, rankOf, withEffects, type Career } from './career';

export type MedalName = 'bronze' | 'silver' | 'gold';

export interface Report {
  result: MissionResult;
  /** What was paid, line by line, before the medal. */
  lines: Array<{ label: string; amount: number }>;
  medal: MedalName | null;
  multiplier: number;
  total: number;
  merit: number;
  /** New rank name, if there was a promotion. */
  promoted: string | null;
  fates: Array<{ who: string; fate: 'recovered' | 'injured' | 'killed' }>;
  replay: boolean;
}

const CLASS_NAMES: Record<ShipClass, [string, string]> = {
  'light-interceptor': ['Interceptor', 'Interceptors'], 'multirole-fighter': ['Fighter', 'Fighters'], 'heavy-fighter': ['Heavy fighter', 'Heavy fighters'],
  bomber: ['Bomber', 'Bombers'], 'ew-fighter': ['Jammer', 'Jammers'], experimental: ['Prototype', 'Prototypes'], gunship: ['Gunship', 'Gunships'],
  transport: ['Transport', 'Transports'], corvette: ['Corvette', 'Corvettes'], frigate: ['Frigate', 'Frigates'], destroyer: ['Destroyer', 'Destroyers'],
  cruiser: ['Cruiser', 'Cruisers'], battleship: ['Battleship', 'Battleships'], carrier: ['Carrier', 'Carriers'], station: ['Station', 'Stations'], object: ['Device', 'Devices'],
};
const CAPITAL: ReadonlySet<ShipClass> = new Set(['corvette', 'frigate', 'destroyer', 'cruiser', 'battleship', 'carrier', 'station']);

/** Gold is everything done and everyone home; silver is either. */
export function medalFor(result: MissionResult): MedalName | null {
  if (!result.won) return null;
  const all = result.objectives.every((o) => o.state === 'done');
  const everyone = result.downed.length === 0;
  return all && everyone && result.hull >= 0.35 ? 'gold' : all || everyone ? 'silver' : 'bronze';
}

/** Close the books on a mission: pay, promote, bury. */
export function settle(career: Career, result: MissionResult, rng: Random): { career: Career; report: Report } {
  const mission = missions.get(result.mission);
  const replay = career.won[mission.id] !== undefined;
  const lines: Report['lines'] = [];
  const line = (label: string, amount: number) => amount > 0 && lines.push({ label, amount });
  let kills = 0;
  let capitals = 0;
  const done = result.objectives.filter((o) => o.state === 'done');
  const secondary = done.filter((o) => o.optional).length;
  if (result.won) {
    line('Mission pay', economy.mission[career.difficulty] ?? 0);
    if (mission.credits > 0) line('Contract', mission.credits);
    const primary = done.length - secondary;
    line(`${primary} ${primary === 1 ? 'objective' : 'objectives'}`, primary * economy.primary);
    line(`${secondary} optional ${secondary === 1 ? 'objective' : 'objectives'}`, secondary * economy.secondary);
    line(`${result.saved} ${result.saved === 1 ? 'ship' : 'ships'} protected`, result.saved * economy.protected);
    if (result.downed.length === 0) line('No losses', economy.noLosses);
  }
  for (const kind of SHIP_CLASSES) {
    const n = result.kills[kind] ?? 0;
    if (n === 0) continue;
    const [one, many] = CLASS_NAMES[kind];
    line(`${n} ${(n === 1 ? one : many).toLowerCase()} destroyed`, n * (economy.kills[kind] ?? 0) * (result.won ? 1 : economy.defeatShare));
    if (kind !== 'object') kills += n;
    if (CAPITAL.has(kind)) capitals += n;
  }
  const medal = medalFor(result);
  const multiplier = (medal ? economy.medals[medal] : 1) * (replay ? economy.replayShare : 1);
  const total = Math.round(lines.reduce((n, l) => n + l.amount, 0) * multiplier);
  const { merit: m } = economy;
  const merit = Math.round(((result.won ? m.mission + secondary * m.secondary : 0) + kills * m.kill + capitals * m.capital) * (replay ? economy.replayShare : 1));

  // A lost mission will be flown again, so nobody is buried for it. After a victory, those already
  // out come a mission nearer to returning, and those shot down today may not
  const people: Career['people'] = {};
  for (const [id, p] of Object.entries(career.people)) {
    if (!result.won) people[id] = p;
    else if (p.status === 'dead') people[id] = p;
    else if (p.out > 1) people[id] = { ...p, out: p.out - 1 };
  }
  const fates: Report['fates'] = (result.won ? result.downed : []).map((who) => {
    const deadly = economy.death[career.difficulty] ?? 0;
    const roll = rng.next();
    if (roll < deadly) {
      people[who] = { status: 'dead', out: 0 };
      return { who, fate: 'killed' };
    }
    if (roll < deadly + 0.45) {
      people[who] = { status: 'injured', out: economy.injuryMissions };
      return { who, fate: 'injured' };
    }
    return { who, fate: 'recovered' };
  });

  const before = rankOf(career);
  let next: Career = {
    ...career, credits: career.credits + total, merit: career.merit + merit, people,
    totals: { sorties: career.totals.sorties + 1, kills: career.totals.kills + kills, seconds: career.totals.seconds + result.time },
  };
  if (result.won) {
    const old = career.won[mission.id];
    const order: MedalName[] = ['bronze', 'silver', 'gold'];
    const best = old && order.indexOf(old.medal) > order.indexOf(medal!) ? old.medal : medal!;
    next.won = { ...career.won, [mission.id]: { times: (old?.times ?? 0) + 1, medal: best, best: Math.min(old?.best ?? Infinity, result.time) } };
    if (!replay) {
      next = withEffects(next, mission.consequences);
      if (mission.choice) next.undecided = mission.id;
    }
    // Something optional can still be done on a second visit, but only counts once
    for (const o of done) {
      const extra = mission.bonus[o.id];
      const flag = `bonus.${mission.id}.${o.id}`;
      if (extra && !next.flags.includes(flag)) next = withEffects(next, { ...extra, flags: [...extra.flags, flag] });
    }
  }
  for (const { who, fate } of fates) if (fate === 'killed' && characters.has(who)) next.flags = [...next.flags, `lost.${who}`];
  const after = rankOf(next);
  return { career: next, report: { result, lines, medal, multiplier, total, merit, promoted: after.index > before.index ? after.name : null, fates, replay } };
}
