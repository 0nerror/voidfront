import { z } from 'zod';
import { campaigns, characters, economies, missions, ships } from '@/data/registry';
import type { ConditionDef, EffectsDef, MissionDef } from '@/data/story';
import { loadoutSchema, stockLoadout } from './fitting';

/** A pilot's whole story so far. Plain data: every change is a function from one career to the next. */
export const careerSchema = z.object({
  campaign: z.string(),
  difficulty: z.string(),
  credits: z.number().int().nonnegative(),
  merit: z.number().int().nonnegative(),
  ships: z.array(z.object({ id: z.number().int(), ship: z.string(), loadout: loadoutSchema })).min(1),
  /** Id of the ship they fly. */
  active: z.number().int(),
  /** Weapons and modules owned but not fitted, by id. */
  store: z.object({ weapons: z.record(z.string(), z.number().int().positive()), modules: z.record(z.string(), z.number().int().positive()) }),
  reputation: z.record(z.string(), z.number()),
  trust: z.record(z.string(), z.number()),
  flags: z.array(z.string()),
  won: z.record(z.string(), z.object({ times: z.number().int().positive(), medal: z.enum(['bronze', 'silver', 'gold']), best: z.number() })),
  /** Missions won whose question has not been answered. */
  undecided: z.string().nullable(),
  people: z.record(z.string(), z.object({ status: z.enum(['injured', 'dead']), /** Missions until fit again. */ out: z.number().int().nonnegative() })),
  totals: z.object({ sorties: z.number().int(), kills: z.number().int(), seconds: z.number() }),
  ending: z.string().nullable(),
});
export type Career = z.infer<typeof careerSchema>;
export type OwnedShip = Career['ships'][number];

/** What carries over between campaigns: some of the truth can only be assembled from several sides. */
export const profileSchema = z.object({ evidence: z.array(z.string()), endings: z.array(z.string()) });
export type Profile = z.infer<typeof profileSchema>;
export const emptyProfile = (): Profile => ({ evidence: [], endings: [] });

export const economy = economies.get('standard');
const EVIDENCE = 'evidence.';
const clampStanding = (n: number): number => Math.max(-100, Math.min(100, n));

export function newCareer(campaignId: string, difficulty: string): Career {
  const campaign = campaigns.get(campaignId);
  return {
    campaign: campaignId, difficulty, credits: economy.startingCredits, merit: 0,
    ships: [{ id: 1, ship: campaign.ship, loadout: stockLoadout(ships.get(campaign.ship)) }],
    active: 1, store: { weapons: {}, modules: {} },
    reputation: { ...campaign.reputation },
    trust: Object.fromEntries(campaign.squad.map((id) => [id, 0])),
    flags: [], won: {}, undecided: null, people: {}, totals: { sorties: 0, kills: 0, seconds: 0 }, ending: null,
  };
}

export function rankOf(career: Career): { index: number; name: string; next: number | null } {
  let index = 0;
  economy.ranks.forEach((r, i) => {
    if (career.merit >= r.merit) index = i;
  });
  return { index, name: economy.ranks[index]!.name, next: economy.ranks[index + 1]?.merit ?? null };
}

export const activeShip = (career: Career): OwnedShip => career.ships.find((s) => s.id === career.active) ?? career.ships[0]!;

export function meets(career: Career, profile: Profile, c: ConditionDef | undefined): boolean {
  if (!c) return true;
  if (!c.flags.every((f) => career.flags.includes(f)) || c.without.some((f) => career.flags.includes(f))) return false;
  if (Object.entries(c.reputation).some(([faction, least]) => (career.reputation[faction] ?? 0) < least)) return false;
  return evidenceOf(career, profile).length >= c.evidence;
}

/** Everything learned about the Gate, in this campaign and all others. */
export const evidenceOf = (career: Career | null, profile: Profile): string[] =>
  [...new Set([...profile.evidence, ...(career?.flags.filter((f) => f.startsWith(EVIDENCE)) ?? [])])];

export type MissionState = 'locked' | 'open' | 'won';

export function missionState(career: Career, profile: Profile, mission: MissionDef): MissionState {
  if (career.won[mission.id]) return 'won';
  return mission.after.every((id) => career.won[id]) && meets(career, profile, mission.requires) ? 'open' : 'locked';
}

/** Characters who cannot fly now. */
export const absent = (career: Career): Set<string> => new Set(Object.keys(career.people));

export function withEffects(career: Career, effects: EffectsDef): Career {
  const reputation = { ...career.reputation };
  for (const [id, n] of Object.entries(effects.reputation)) reputation[id] = clampStanding((reputation[id] ?? 0) + n);
  const trust = { ...career.trust };
  for (const [id, n] of Object.entries(effects.trust)) trust[id] = clampStanding((trust[id] ?? 0) + n);
  return { ...career, reputation, trust, flags: [...new Set([...career.flags, ...effects.flags])] };
}

/** Answer the question a mission ended on. */
export function decide(career: Career, optionId: string): Career {
  const option = career.undecided ? missions.get(career.undecided).choice?.options.find((o) => o.id === optionId) : undefined;
  if (!option) throw new Error(`No decision "${optionId}" is waiting`);
  return { ...withEffects(career, option.effects), undecided: null, ending: option.ending ?? career.ending };
}

export const isFit = (career: Career, id: string): boolean => career.people[id] === undefined;
export const callsign = (id: string): string => characters.get(id).callsign;
