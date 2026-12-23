import {
  campaigns, characters, difficulties, doctrines, economies, endings, environments, factions, lightingPresets, lore, missions, modules, sectors, ships, themes, weapons,
} from './registry';
import type { ConditionDef, EffectsDef, MissionDef, OrderDef, TriggerDef } from './story';

/**
 * Checks that every id named in the data exists and that every flag asked for can be earned.
 * Schemas check each file alone; this checks them against each other. Returns what is wrong.
 */
export function validateContent(): string[] {
  const problems: string[] = [];
  const must = (ok: boolean, where: string, what: string): void => {
    if (!ok) problems.push(`${where}: ${what}`);
  };
  const known = (registry: { has(id: string): boolean; label: string }, id: string | undefined, where: string): void =>
    must(id === undefined || registry.has(id), where, `unknown ${registry.label} "${id}"`);

  for (const f of factions.all()) must(themes.has(f.id) || f.id === 'ancient', `faction ${f.id}`, 'has no music');
  for (const s of sectors.all()) {
    known(environments, s.environment, `sector ${s.id}`);
    known(lightingPresets, s.lighting, `sector ${s.id}`);
    for (const p of s.ships) known(ships, p.ship, `sector ${s.id}`);
  }
  for (const s of ships.all()) {
    known(factions, s.faction, `ship ${s.id}`);
    for (const kind of ['primary', 'secondary'] as const) {
      for (const m of s.weapons?.[kind] ?? []) {
        known(weapons, m.weapon, `ship ${s.id}`);
        if (!weapons.has(m.weapon)) continue;
        const w = weapons.get(m.weapon);
        must(w.kind === (kind === 'primary' ? 'gun' : 'missile'), `ship ${s.id}`, `${w.id} is on the wrong kind of mount`);
        must(w.size <= m.size, `ship ${s.id}`, `${w.id} is too large for its mount`);
      }
    }
    for (const t of s.capital?.turrets ?? []) known(weapons, t.weapon, `ship ${s.id}`);
  }
  for (const m of modules.all()) known(factions, m.maker, `module ${m.id}`);
  for (const e of economies.all()) {
    for (const d of difficulties.all()) must(e.mission[d.id] !== undefined && e.death[d.id] !== undefined, `economy ${e.id}`, `says nothing about ${d.id}`);
  }

  const earned = new Set<string>();
  const earn = (fx: EffectsDef, where: string): void => {
    fx.flags.forEach((f) => earned.add(f));
    Object.keys(fx.reputation).forEach((f) => known(factions, f, where));
    Object.keys(fx.trust).forEach((c) => known(characters, c, where));
  };
  for (const c of characters.all()) {
    known(factions, c.faction, `character ${c.id}`);
    earned.add(`lost.${c.id}`);
  }
  for (const m of missions.all()) {
    checkMission(m, must, known);
    earn(m.consequences, `mission ${m.id}`);
    for (const fx of Object.values(m.bonus)) earn(fx, `mission ${m.id}`);
    for (const o of m.choice?.options ?? []) earn(o.effects, `mission ${m.id}`);
  }
  const wanted = (c: ConditionDef | undefined, where: string): void => {
    if (!c) return;
    for (const f of [...c.flags, ...c.without]) must(earned.has(f), where, `nothing ever sets the flag "${f}"`);
    Object.keys(c.reputation).forEach((f) => known(factions, f, where));
    must(c.evidence <= [...earned].filter((f) => f.startsWith('evidence.')).length, where, 'asks for more evidence than there is');
  };
  for (const m of missions.all()) {
    wanted(m.requires, `mission ${m.id}`);
    m.choice?.options.forEach((o) => wanted(o.requires, `mission ${m.id}`));
  }
  for (const e of endings.all()) e.epilogues.forEach((p) => wanted(p.requires, `ending ${e.id}`));
  for (const l of lore.all()) wanted(l.requires, `lore ${l.id}`);

  const claimed = new Set<string>();
  for (const c of campaigns.all()) {
    const where = `campaign ${c.id}`;
    known(factions, c.faction, where);
    known(ships, c.ship, where);
    c.squad.forEach((id) => known(characters, id, where));
    Object.keys(c.reputation).forEach((f) => known(factions, f, where));
    for (const id of c.missions) {
      known(missions, id, where);
      must(!claimed.has(id), where, `mission "${id}" belongs to two campaigns`);
      claimed.add(id);
      if (!missions.has(id)) continue;
      const m = missions.get(id);
      must(m.act <= c.acts.length, where, `mission "${id}" is in an act that does not exist`);
      for (const after of m.after) must(c.missions.indexOf(after) >= 0 && c.missions.indexOf(after) < c.missions.indexOf(id), where, `"${id}" waits for "${after}", which does not come before it`);
    }
    must(c.missions.some((id) => missions.has(id) && missions.get(id).choice?.options.some((o) => o.ending)), where, 'never ends');
  }
  for (const m of missions.all()) must(claimed.has(m.id), `mission ${m.id}`, 'belongs to no campaign');
  return problems;
}

type Must = (ok: boolean, where: string, what: string) => void;
type Known = (registry: { has(id: string): boolean; label: string }, id: string | undefined, where: string) => void;

function checkMission(m: MissionDef, must: Must, known: Known): void {
  const where = `mission ${m.id}`;
  const units = new Set(m.units.map((u) => u.id));
  const objectives = new Set(m.objectives.map((o) => o.id));
  must(units.size === m.units.length && objectives.size === m.objectives.length, where, 'has two units or objectives with one id');
  const unit = (id: string | undefined, player = true): void => must(id === undefined || units.has(id) || (player && id === 'player'), where, `unknown unit "${id}"`);
  const objective = (id: string | undefined): void => must(id === undefined || objectives.has(id), where, `unknown objective "${id}"`);
  const trigger = (t: TriggerDef | undefined): void => {
    if (!t) return;
    objective(t.done);
    objective(t.failed);
    for (const id of [t.gone, t.arrived, t.hurt?.unit, t.near?.unit]) unit(id, false);
  };
  const order = (o: OrderDef): void => {
    if (o.kind === 'assault' || o.kind === 'escort') o.units.forEach((id) => unit(id));
  };
  known(sectors, m.sector, where);
  known(ships, m.issue, where);
  if (m.classes.length > 0) must(m.issue !== undefined && ships.has(m.issue) && m.classes.includes(ships.get(m.issue).class), where, 'must lend a ship of a class it accepts');
  const bounds = sectors.has(m.sector) ? sectors.get(m.sector).boundary : Infinity;
  for (const u of m.units) {
    known(ships, u.ship, where);
    known(doctrines, u.doctrine, where);
    u.pilots.forEach((p) => {
      known(characters, p, where);
      must(!characters.has(p) || characters.get(p).barks !== undefined, where, `${p} flies but has nothing to say`);
    });
    if (Array.isArray(u.at)) must(Math.hypot(...u.at) < bounds, where, `${u.id} starts outside the sector`);
    else unit(u.at.from);
    trigger(u.when);
    order(u.order);
  }
  for (const o of m.objectives) {
    trigger(o.when);
    if ('units' in o) o.units.forEach((id) => unit(id));
    if (o.kind === 'reach') must(Math.hypot(...o.at) < bounds, where, `objective ${o.id} is outside the sector`);
    if (o.kind === 'disable') {
      unit(o.unit, false);
      const def = m.units.find((u) => u.id === o.unit);
      must(def !== undefined && ships.has(def.ship) && (ships.get(def.ship).capital?.subsystems.some((s) => s.name === o.system) ?? false), where, `${o.unit} has no "${o.system}"`);
    }
  }
  for (const b of m.beats) {
    trigger(b.when);
    b.say.forEach((l) => known(characters, l.who, where));
    if (b.order) {
      unit(b.order.unit, false);
      order(b.order.to);
    }
  }
  for (const l of [...m.briefing, ...m.won, ...m.lost, ...(m.choice?.options.flatMap((o) => o.reply) ?? [])]) known(characters, l.who, where);
  Object.keys(m.bonus).forEach((id) => {
    objective(id);
    must(m.objectives.find((o) => o.id === id)?.optional ?? false, where, `bonus "${id}" is not an optional objective`);
  });
  m.choice?.options.forEach((o) => known(endings, o.ending, where));
}
