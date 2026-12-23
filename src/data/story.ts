import { z } from 'zod';
import { vec3 } from './schemas';

/** Characters, missions and campaigns. All story lives in JSON that these describe. */

const line = z.object({ who: z.string().min(1), text: z.string().min(1) });
const lines = z.array(line).default([]);

/** Every condition given must hold. `delay` counts from the moment they first do. */
export const triggerSchema = z.object({
  /** Seconds since launch. */
  at: z.number().nonnegative().optional(),
  /** Objective completed, or failed. */
  done: z.string().optional(),
  failed: z.string().optional(),
  /** Every ship of this unit destroyed or departed. */
  gone: z.string().optional(),
  arrived: z.string().optional(),
  /** Any ship of this unit below a fraction of its hull. */
  hurt: z.object({ unit: z.string(), below: z.number().min(0).max(1) }).optional(),
  /** Player this close to a unit or a point. */
  near: z.object({ unit: z.string().optional(), point: vec3.optional(), range: z.number().positive() }).optional(),
  delay: z.number().nonnegative().default(0),
});
export type TriggerDef = z.infer<typeof triggerSchema>;

export const orderSchema = z.discriminatedUnion('kind', [
  /** Fight whatever is nearest. */
  z.object({ kind: z.literal('engage') }),
  /** Go for these units first, whatever else is happening. */
  z.object({ kind: z.literal('assault'), units: z.array(z.string()).min(1) }),
  /** Stay with these units and fight what threatens them. `player` is the player's ship. */
  z.object({ kind: z.literal('escort'), units: z.array(z.string()).min(1) }),
  /** Patrol round a point; fight what comes near. */
  z.object({ kind: z.literal('hold'), at: vec3 }),
  /** Large ships: sail these waypoints, then leave the sector or stop. */
  z.object({ kind: z.literal('sail'), path: z.array(vec3).min(1), leave: z.boolean().default(false), throttle: z.number().min(0).max(1).default(0.7) }),
  z.object({ kind: z.literal('withdraw') }),
  /** Adrift. */
  z.object({ kind: z.literal('drift') }),
]);
export type OrderDef = z.infer<typeof orderSchema>;

export const unitSchema = z.object({
  id: z.string().min(1),
  ship: z.string().min(1),
  count: z.number().int().positive().default(1),
  /** Neutral ships are never shot at. */
  team: z.enum(['friendly', 'hostile', 'neutral']).default('hostile'),
  name: z.string().optional(),
  /** Characters flying these ships, in order. */
  pilots: z.array(z.string()).default([]),
  /** Takes the player's orders. */
  wing: z.boolean().default(false),
  doctrine: z.string().optional(),
  /** A place in the sector, or a bearing (right, up) from something as it is when they arrive. */
  at: z.union([vec3, z.object({ from: z.string(), distance: z.number().nonnegative(), bearingDeg: z.tuple([z.number(), z.number()]) })]),
  /** Heading, for units placed by position. Others arrive facing what they came for. */
  yawDeg: z.number().default(0),
  /** Fraction of hull and shields it starts with. */
  condition: z.number().min(0.05).max(1).default(1),
  when: triggerSchema.optional(),
  order: orderSchema.default({ kind: 'engage' }),
});
export type UnitDef = z.infer<typeof unitSchema>;

const objectiveBase = {
  id: z.string().min(1),
  text: z.string().min(1),
  optional: z.boolean().default(false),
  /** Hidden until this happens. */
  when: triggerSchema.optional(),
  /** Fails if not done this many seconds after it appears. */
  limit: z.number().positive().optional(),
};
export const objectiveSchema = z.discriminatedUnion('kind', [
  z.object({ ...objectiveBase, kind: z.literal('destroy'), units: z.array(z.string()).min(1) }),
  /** Knock out one system of a large ship. Destroying the ship also counts unless `intact`. */
  z.object({ ...objectiveBase, kind: z.literal('disable'), unit: z.string(), system: z.string(), intact: z.boolean().default(false) }),
  /** Fails when fewer than `keep` are left; done when everything else is. */
  z.object({ ...objectiveBase, kind: z.literal('protect'), units: z.array(z.string()).min(1), keep: z.number().int().positive().default(1) }),
  /** The player, or a unit, gets somewhere. */
  z.object({ ...objectiveBase, kind: z.literal('reach'), unit: z.string().default('player'), at: vec3, radius: z.number().positive() }),
  /** Stay close to each unit for a while. `collect` takes it aboard. */
  z.object({
    ...objectiveBase, kind: z.literal('scan'), units: z.array(z.string()).min(1), range: z.number().positive(), seconds: z.number().positive(),
    collect: z.boolean().default(false),
  }),
  /** Units leave the sector alive. */
  z.object({ ...objectiveBase, kind: z.literal('depart'), units: z.array(z.string()).min(1), keep: z.number().int().positive().default(1) }),
  z.object({ ...objectiveBase, kind: z.literal('survive'), seconds: z.number().positive() }),
]);
export type ObjectiveDef = z.infer<typeof objectiveSchema>;

export const MISSION_TYPES = [
  'patrol', 'interception', 'escort', 'strike', 'bombing', 'recon', 'rescue', 'defense', 'search-and-destroy', 'sabotage', 'capital-engagement', 'survival',
] as const;

/** What a mission or a choice changes in the career. */
export const effectsSchema = z.object({
  flags: z.array(z.string()).default([]),
  /** Faction standing, -100..100. */
  reputation: z.record(z.string(), z.number()).default({}),
  /** How a character feels about the player, -100..100. */
  trust: z.record(z.string(), z.number()).default({}),
});
export type EffectsDef = z.infer<typeof effectsSchema>;

/** Flags that must, or must not, be set. */
export const conditionSchema = z.object({
  flags: z.array(z.string()).default([]),
  without: z.array(z.string()).default([]),
  /** Minimum faction standing. */
  reputation: z.record(z.string(), z.number()).default({}),
  /** At least this many flags beginning with `evidence.`, across every campaign played. */
  evidence: z.number().int().nonnegative().default(0),
});
export type ConditionDef = z.infer<typeof conditionSchema>;

export const missionSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  type: z.enum(MISSION_TYPES),
  act: z.number().int().positive(),
  location: z.string().min(1),
  /** One paragraph for the briefing screen. */
  description: z.string().min(1),
  /** 1..5, how hard it is beside its neighbours. Shown, not applied. */
  threat: z.number().int().min(1).max(5),
  sector: z.string().min(1),
  start: z.object({ at: vec3, yawDeg: z.number().default(0) }),
  /** Ship classes allowed. Empty means any fighter. */
  classes: z.array(z.string()).default([]),
  /** Lent for this mission to a pilot who owns nothing suitable. */
  issue: z.string().optional(),
  /** Advice on what to fly. */
  advice: z.string().default(''),
  /** Missions that must be won first. */
  after: z.array(z.string()).default([]),
  requires: conditionSchema.optional(),
  briefing: z.array(line).min(1),
  units: z.array(unitSchema).min(1),
  objectives: z.array(objectiveSchema).min(1),
  beats: z.array(z.object({ when: triggerSchema, say: lines, /** Replaces a unit's order. */ order: z.object({ unit: z.string(), to: orderSchema }).optional(), lose: z.boolean().default(false) })).default([]),
  /** Applied on victory, and for optional objectives when they are done. */
  consequences: effectsSchema.default({ flags: [], reputation: {}, trust: {} }),
  bonus: z.record(z.string(), effectsSchema).default({}),
  credits: z.number().int().nonnegative().default(0),
  won: lines,
  lost: lines,
  /** Asked in the debrief after a victory. */
  choice: z
    .object({
      prompt: z.string().min(1),
      options: z
        .array(z.object({ id: z.string(), label: z.string().min(1), reply: lines, requires: conditionSchema.optional(), effects: effectsSchema.default({ flags: [], reputation: {}, trust: {} }), /** Ends the campaign. */ ending: z.string().optional() }))
        .min(2),
    })
    .optional(),
});
export type MissionDef = z.infer<typeof missionSchema>;

export const ROLES = ['commander', 'wingman', 'hotshot', 'specialist', 'intelligence', 'outsider'] as const;
const barks = z.array(z.string()).min(1);
export const characterSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  callsign: z.string().min(1),
  faction: z.string().min(1),
  role: z.enum(ROLES),
  bio: z.string().min(1),
  /** Drawn, not photographed: see Portrait. */
  portrait: z.object({
    skin: z.string(), hair: z.string(), style: z.enum(['crop', 'swept', 'bun', 'long', 'bald', 'braids', 'crest', 'fronds', 'hood', 'curls']),
    eyes: z.string(), feature: z.enum(['none', 'scar', 'visor', 'beard', 'goggles', 'markings', 'mask', 'monocle', 'lines']).default('none'),
    jaw: z.number().min(0).max(1).default(0.5), brow: z.number().min(-1).max(1).default(0),
  }),
  /** What they say on the radio, unprompted. Only for those who fly. */
  barks: z
    .object({
      kill: barks, hurt: barks, ack: barks, praise: barks, lost: barks,
      /** Enemies in range; a missile at the player; the player in trouble; back in formation; a large ship sighted. */
      contact: barks, missile: barks, cover: barks, regroup: barks, large: barks,
      /** Answers to a request for a report, by condition; and shields gone. */
      fine: barks, worn: barks, bad: barks, shields: barks,
    })
    .optional(),
  /** What a commander says as objectives are met or lost, and when something they guard is failing. */
  orders: z.object({ objective: barks, failed: barks, danger: barks }).optional(),
});
export type BarkKind = keyof NonNullable<z.infer<typeof characterSchema>['barks']>;
export type CharacterDef = z.infer<typeof characterSchema>;

export const campaignSchema = z.object({
  id: z.string().min(1),
  order: z.number().int(),
  faction: z.string().min(1),
  title: z.string().min(1),
  premise: z.string().min(1),
  /** The player's ship, wing and commander. */
  ship: z.string().min(1),
  squad: z.array(z.string()).min(5),
  prologue: z.array(z.string()).min(1),
  acts: z.array(z.string()).min(1),
  missions: z.array(z.string()).min(1),
  reputation: z.record(z.string(), z.number()),
});
export type CampaignDef = z.infer<typeof campaignSchema>;

export const endingSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  pages: z.array(z.string()).min(1),
  /** Extra closing paragraphs, for those whose conditions hold. */
  epilogues: z.array(z.object({ requires: conditionSchema, text: z.string().min(1) })).default([]),
});
export type EndingDef = z.infer<typeof endingSchema>;

/** Database entries, some hidden until the player has earned them. */
export const loreSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  topic: z.enum(['Factions', 'The Gate', 'Aetherium', 'Places', 'History']),
  text: z.array(z.string()).min(1),
  requires: conditionSchema.optional(),
});
export type LoreDef = z.infer<typeof loreSchema>;
