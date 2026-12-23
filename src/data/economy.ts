import { z } from 'zod';
import { SHIP_CLASSES } from './schemas';

const credits = z.number().int().nonnegative();

/** Every number that turns flying into money and rank. */
export const economySchema = z.object({
  id: z.string().min(1),
  /** Base pay by difficulty id. */
  mission: z.record(z.string(), credits),
  kills: z.partialRecord(z.enum(SHIP_CLASSES), credits),
  primary: credits,
  secondary: credits,
  protected: credits,
  noLosses: credits,
  /** Kept by a pilot who loses the mission: share of kills only. */
  defeatShare: z.number().min(0).max(1),
  /** Share of everything for flying a mission already won. */
  replayShare: z.number().min(0).max(1),
  /** Standing needed to buy from another faction. */
  foreignStanding: z.number(),
  medals: z.object({ bronze: z.number(), silver: z.number(), gold: z.number() }),
  /** Fraction of price returned when selling. */
  resale: z.number().min(0).max(1),
  startingCredits: credits,
  ranks: z.array(z.object({ name: z.string().min(1), merit: credits })).min(2),
  merit: z.object({ mission: credits, secondary: credits, kill: credits, capital: credits }),
  /** When a wing ship is lost, how often its pilot dies, by difficulty id; and missions missed when injured. */
  death: z.record(z.string(), z.number().min(0).max(1)),
  injuryMissions: z.number().int().positive(),
});
export type EconomyDef = z.infer<typeof economySchema>;

export const MODULE_SLOTS = ['shield', 'armour', 'engine', 'reactor', 'computer', 'sensors', 'defence'] as const;
export type ModuleSlot = (typeof MODULE_SLOTS)[number];

const change = z.number().min(-0.9).max(3).optional();
/** One upgrade. Fractions multiply (0.2 is +20%); plain numbers add. */
export const moduleSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slot: z.enum(MODULE_SLOTS),
  /** For engines: what the ship sounds like with it, from data/audio/engines.json. */
  drive: z.string().optional(),
  description: z.string().min(1),
  price: credits,
  rank: z.number().int().nonnegative().default(0),
  /** Faction that makes it. Others need good standing to buy it. */
  maker: z.string().optional(),
  power: z.number().nonnegative(),
  /** Tonnes. Mass slows acceleration and turning by itself. */
  mass: z.number(),
  /** Ship classes it fits. Empty means any. */
  classes: z.array(z.string()).default([]),
  /** Fractions. */
  scale: z.object({
    hull: change, shield: change, shieldRecharge: change, shieldDelay: change, thrust: change, maxSpeed: change, turn: change,
    boostSeconds: change, capacitor: change, recharge: change, lockRange: change, lockSpeed: change, radar: change, signature: change,
    gimbal: change, spread: change, ammo: change,
  }).default({}),
  /** Amounts. */
  add: z.object({ decoys: z.number().int().optional(), deflect: z.number().optional(), jamming: z.number().optional(), power: z.number().optional() }).default({}),
});
export type ModuleDef = z.infer<typeof moduleSchema>;
