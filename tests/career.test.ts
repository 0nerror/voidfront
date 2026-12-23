import { DEFAULT_VOLUMES } from '@/game/audio/Mixer';
import { describe, expect, it } from 'vitest';
import { campaigns, endings, missions, modules, ships, weapons } from '@/data/registry';
import { MODULE_SLOTS } from '@/data/economy';
import { activeShip, decide, economy, emptyProfile, meets, missionState, newCareer, rankOf, type Career } from '@/game/career/career';
import { fit, stockLoadout } from '@/game/career/fitting';
import { buyShip, modulesFor, mountModule, mountWeapon, objection, sellShip, shipOffer, weaponsFor } from '@/game/career/market';
import { medalFor, settle } from '@/game/career/rewards';
import { choices, missionSortie, shipFor } from '@/game/career/sortie';
import { Random } from '@/game/core/random';
import type { MissionResult } from '@/game/mission/Mission';
import { memoryVault } from '@/persistence/db';
import { autosave, listSaves, readSave, saveCopy, SAVE_VERSION } from '@/persistence/saves';
import { parsePreferences } from '@/stores/preferences';

const start = (): Career => newCareer('commonwealth', 'normal');
const rich = (): Career => ({ ...start(), credits: 500_000, merit: 1000, reputation: { terran: 100, veyr: 100, sylari: 100, kharad: 100 } });
function won(id: string, change: Partial<MissionResult> = {}): MissionResult {
  const m = missions.get(id);
  return {
    mission: id, won: true, time: 100, hull: 1, kills: {}, saved: 0, downed: [],
    objectives: m.objectives.map((o) => ({ id: o.id, text: o.text, optional: o.optional, state: 'done' })), ...change,
  } as MissionResult;
}
const rng = () => new Random(3);

describe('rewards', () => {
  it('pays mission, objectives, kills and medal as the economy says', () => {
    const { report, career } = settle(start(), won('t1-night-shift', { kills: { 'light-interceptor': 2 } }), rng());
    const m = missions.get('t1-night-shift');
    const optional = m.objectives.filter((o) => o.optional).length;
    const sum = 2000 + m.credits + (m.objectives.length - optional) * 500 + optional * 250 + 500 + 2 * economy.kills['light-interceptor']!;
    expect(report.medal).toBe('gold');
    expect(report.total).toBe(Math.round(sum * 1.3));
    expect(career.credits).toBe(start().credits + report.total);
  });
  it('gives medals for completeness, survival and care', () => {
    const base = won('t1-night-shift');
    expect(medalFor({ ...base, hull: 0.1 })).toBe('silver');
    expect(medalFor({ ...base, downed: ['okoro'], objectives: base.objectives.map((o) => (o.optional ? { ...o, state: 'failed' } : o)) })).toBe('bronze');
    expect(medalFor({ ...base, won: false })).toBeNull();
  });
  it('pays half for kills in defeat, and buries nobody', () => {
    const { report, career } = settle(start(), won('t1-night-shift', { won: false, kills: { bomber: 1 }, downed: ['okoro'] }), rng());
    expect(report.total).toBe(150);
    expect(career.people).toEqual({});
    expect(career.won).toEqual({});
  });
  it('pays half and changes nothing in the story on a repeat', () => {
    const once = settle(start(), won('t1-night-shift'), rng());
    const twice = settle(once.career, won('t1-night-shift'), rng());
    expect(twice.report.total).toBe(Math.round(once.report.total / 2));
    expect(twice.career.reputation).toEqual(once.career.reputation);
    expect(twice.career.trust).toEqual(once.career.trust);
  });
  it('brings the injured back after two missions and never the dead', () => {
    const career: Career = { ...start(), people: { okoro: { status: 'injured', out: 2 }, lindqvist: { status: 'dead', out: 0 } } };
    const one = settle(career, won('t1-night-shift'), rng()).career;
    expect(one.people.okoro?.out).toBe(1);
    expect(settle(one, won('t2-bread-and-fuel'), rng()).career.people).toEqual({ lindqvist: { status: 'dead', out: 0 } });
  });
  it('leaves everyone alive on Easy', () => {
    for (let s = 0; s < 40; s++) {
      const { report } = settle(newCareer('commonwealth', 'easy'), won('t1-night-shift', { downed: ['okoro', 'lindqvist'] }), new Random(s));
      expect(report.fates.some((f) => f.fate === 'killed')).toBe(false);
    }
  });
  it('makes a Wing Commander of a pilot who finishes a campaign well', () => {
    let career = start();
    for (const id of campaigns.get('commonwealth').missions) career = settle(career, won(id, { kills: { 'multirole-fighter': 4 } }), rng()).career;
    expect(rankOf(career).index).toBeGreaterThanOrEqual(3);
    expect(rankOf({ ...career, merit: 240 }).name).toBe('Wing Commander');
  });
});

describe('story', () => {
  it.each(campaigns.all().map((c) => c.id))('%s runs from first mission to an ending, whatever is chosen', (id) => {
    for (const pick of [0, 1, 2]) {
      let career = newCareer(id, 'normal');
      for (const m of campaigns.get(id).missions) {
        expect(missionState(career, emptyProfile(), missions.get(m))).toBe('open');
        career = settle(career, won(m), rng()).career;
        if (!career.undecided) continue;
        const open = missions.get(m).choice!.options.filter((o) => meets(career, emptyProfile(), o.requires));
        career = decide(career, open[pick % open.length]!.id);
      }
      expect(career.ending).not.toBeNull();
      expect(endings.has(career.ending!)).toBe(true);
    }
  });
  it('can reach all six endings, and Unity only with the truth from more than one side', () => {
    const offered = new Set(campaigns.all().flatMap((c) => missions.get(c.missions.at(-1)!).choice!.options.map((o) => o.ending)));
    expect(offered).toEqual(new Set(endings.all().map((e) => e.id)));
    for (const c of campaigns.all()) {
      const unity = missions.get(c.missions.at(-1)!).choice!.options.find((o) => o.ending === 'unity')!;
      const kind: Career = { ...newCareer(c.id, 'normal'), reputation: { terran: 50, veyr: 50, sylari: 50, kharad: 50 } };
      const own = c.missions.flatMap((m) => [...missions.get(m).consequences.flags, ...Object.values(missions.get(m).bonus).flatMap((b) => b.flags)]);
      const alone = { ...kind, flags: own };
      expect(meets(alone, emptyProfile(), unity.requires)).toBe(false);
      expect(meets(alone, { evidence: ['evidence.cassander', 'evidence.picket', 'evidence.archive', 'evidence.weapon', 'evidence.pulse', 'evidence.hunger'], endings: [] }, unity.requires)).toBe(true);
    }
  });
});

describe('market and fitting', () => {
  it('sells only to those with the rank, the standing and the money', () => {
    for (const s of ships.all().filter((x) => x.market)) expect(shipOffer(rich(), s).barred).toBeNull();
    expect(shipOffer({ ...rich(), credits: 0 }, ships.get('tcn-maul')).barred).toMatch(/credits/);
    expect(shipOffer({ ...rich(), merit: 0 }, ships.get('tcn-maul')).barred).toMatch(/rank/);
    expect(shipOffer({ ...rich(), reputation: {} }, ships.get('vdm-spatha')).barred).toMatch(/standing/);
  });
  it('keeps every ship bought, returns what was fitted when one is sold, and always leaves one', () => {
    let career = buyShip(rich(), 'tcn-maul');
    expect(career.ships).toHaveLength(2);
    expect(activeShip(career).ship).toBe('tcn-maul');
    const module = modulesFor(career, 'shield')[0]!;
    career = mountModule(career, 'shield', module);
    career = sellShip(career, activeShip(career).id);
    expect(career.store.modules[module]).toBe(1);
    expect(() => sellShip(career, activeShip(career).id)).toThrow();
  });
  it('never charges twice for equipment already owned', () => {
    let career = rich();
    const mount = weaponsFor(career, 'primary', 0).find((w) => w !== activeShip(career).loadout.primary[0])!;
    const stock = activeShip(career).loadout.primary[0]!;
    career = mountWeapon(career, 'primary', 0, mount);
    const after = career.credits;
    career = mountWeapon(mountWeapon(career, 'primary', 0, stock), 'primary', 0, mount);
    expect(career.credits).toBe(after);
    expect(after).toBe(500_000 - weapons.get(mount).price!);
  });
  it('refuses more modules than the reactor can feed, and says why', () => {
    const ship = ships.get('tcn-halberd');
    const heavy = Object.fromEntries((MODULE_SLOTS).flatMap((slot) => {
      const best = modules.all().filter((m) => m.slot === slot && m.power > 0).sort((a, b) => b.power - a.power)[0];
      return best ? [[slot, best.id]] : [];
    }));
    const { problems, power } = fit({ ...ship, power: 1 }, { ...stockLoadout(ship), modules: heavy });
    expect(power.used).toBeGreaterThan(power.most);
    expect(problems.join()).toMatch(/power/);
  });
  it('gives every module something to gain and something to pay', () => {
    const base = ships.get('tcn-halberd');
    for (const m of modules.all()) {
      const lower = new Set(['shieldDelay', 'signature', 'spread']); // less is better
      const effects = [...Object.entries(m.scale).map(([k, v]) => (lower.has(k) ? -(v ?? 0) : v ?? 0)), ...Object.values(m.add).map((v) => v ?? 0)];
      expect(effects.some((v) => v > 0), m.id).toBe(true);
      expect(m.power > 0 || m.mass > 0 || effects.some((v) => v < 0), m.id).toBe(true);
      expect(fit(base, { ...stockLoadout(base), modules: { [m.slot]: m.id } }).ship.flight.mass).toBe(base.flight.mass + m.mass);
    }
  });
  it('explains an objection without making the change', () => {
    expect(objection(() => buyShip({ ...rich(), credits: 0 }, 'tcn-maul'))).toMatch(/credits/);
    expect(objection(() => buyShip(rich(), 'tcn-maul'))).toBeNull();
  });
  it('lends a ship where the pilot has none that will do', () => {
    const m = missions.get('t5-the-praetors-door');
    expect(choices(start(), m)).toEqual([]);
    expect(m.classes).toContain(shipFor(start(), m, null).class);
    const owner = buyShip(rich(), 'tcn-maul');
    expect(choices(owner, m).map((s) => s.ship)).toEqual(['tcn-maul']);
    expect(missionSortie(owner, m, activeShip(owner)).ship.id).toBe('tcn-maul');
  });
});

describe('saves', () => {
  it('come back as they were written, newest first', async () => {
    const vault = memoryVault();
    const career = buyShip(rich(), 'tcn-maul');
    await autosave(vault, start());
    await autosave(vault, career);
    await saveCopy(vault, career);
    const saves = await listSaves(vault);
    expect(saves).toHaveLength(2);
    for (const s of saves) expect(s.career).toEqual(career);
  });
  it('are brought forward step by step from old versions', () => {
    const v0 = { version: 0, key: 'k', type: 'auto', savedAt: 1, career: start() };
    const { type, ...rest } = v0;
    expect(readSave(v0)).toBeNull();
    expect(readSave(v0, { 0: () => ({ ...rest, kind: type }) }, SAVE_VERSION)?.career).toEqual(start());
    expect(readSave({ ...v0, version: SAVE_VERSION + 1 })).toBeNull();
  });
  it('survive content that no longer exists, and refuse damage', () => {
    const career = { ...start(), store: { weapons: { 'old-gun': 2 }, modules: {} }, ships: [{ id: 1, ship: 'gone', loadout: { primary: [], secondary: [], modules: {} } }] };
    const save = readSave({ version: 1, key: 'k', kind: 'auto', savedAt: 1, career });
    expect(save?.career.ships[0]?.ship).toBe('tcn-halberd');
    expect(save?.career.store.weapons).toEqual({});
    for (const bad of [null, 'x', {}, { version: 1 }, { version: 1, key: 'k', kind: 'auto', savedAt: 1, career: { ...career, credits: -5 } }]) expect(readSave(bad)).toBeNull();
  });
  it('keeps preferences from the version before missions', () => {
    const now = parsePreferences(null);
    const { volumes, cinematics, ...old } = now;
    expect([volumes, cinematics]).toEqual([DEFAULT_VOLUMES, true]);
    const kept = parsePreferences(JSON.stringify({ ...old, version: 2, sensitivity: 1.4 }));
    expect(kept).toMatchObject({ version: 4, sensitivity: 1.4, volumes: DEFAULT_VOLUMES, cinematics: true });
  });
  it('carries two old volumes over to eight', () => {
    const { volumes: _, ...old } = parsePreferences(null);
    const read = (volume: number, music: number) => parsePreferences(JSON.stringify({ ...old, version: 3, volume, music })).volumes;
    expect(read(0.7, 0.5)).toEqual(DEFAULT_VOLUMES); // never touched: the new balance
    expect(read(0.7, 0)).toEqual({ ...DEFAULT_VOLUMES, music: 0 });
    expect(read(0.35, 0.5).engines).toBeCloseTo(DEFAULT_VOLUMES.engines / 2);
    expect(Math.max(...Object.values(read(1, 1)))).toBeLessThanOrEqual(1);
  });
});
