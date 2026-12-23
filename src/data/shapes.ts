import { z } from 'zod';

/**
 * Shapes for the faction ship kits. Metres, ship space: -Z forward, +Y up. Anything placed at
 * x > 0 is mirrored to the other side unless `single`. Each faction draws the same numbers in
 * its own style, so a new ship needs JSON and nothing else.
 */
const at = z.tuple([z.number(), z.number(), z.number()]);
const single = z.boolean().default(false);

const wing = z.object({
  /** Leading edge at the root. */
  at,
  span: z.number().positive(),
  chord: z.number().positive(),
  /** Tip chord as a fraction of the root's. */
  tip: z.number().min(0.02).max(1.5).default(0.4),
  /** How far aft the tip's leading edge sits. Negative sweeps forward. */
  sweep: z.number().default(0),
  rise: z.number().default(0),
  thick: z.number().positive(),
  single,
});
const pod = z.object({ at, length: z.number().positive(), radius: z.number().positive(), single });
const engine = z.object({ at, radius: z.number().positive() });

export const fighterShapeSchema = z.object({
  kind: z.literal('fighter'),
  length: z.number().positive(),
  /** Half-width and half-height of the fuselage. */
  beam: z.number().positive(),
  height: z.number().positive(),
  /** Where along the hull it is widest, 0 nose to 1 tail. */
  waist: z.number().min(0.2).max(0.9).default(0.6),
  /** Nose width as a fraction of the beam. */
  nose: z.number().min(0.02).max(1).default(0.15),
  wings: z.array(wing).default([]),
  fins: z.array(z.object({ at, height: z.number(), chord: z.number().positive(), lean: z.number().default(0), sweep: z.number().default(1), single })).default([]),
  engines: z.array(engine).min(1),
  guns: z.array(z.object({ at, length: z.number().positive(), radius: z.number().positive() })),
  rails: z.array(z.object({ at, size: z.number().positive().default(1) })).default([]),
  pods: z.array(pod).default([]),
  /** Radar dome. */
  dome: z.object({ at, radius: z.number().positive() }).optional(),
  canopy: z.object({ z: z.number(), y: z.number(), length: z.number().positive(), width: z.number().positive(), height: z.number().positive() }),
  seed: z.number().int().default(1),
});
export type FighterShape = z.infer<typeof fighterShapeSchema>;

export const capitalShapeSchema = z.object({
  kind: z.literal('capital'),
  length: z.number().positive(),
  beam: z.number().positive(),
  height: z.number().positive(),
  waist: z.number().min(0.2).max(0.9).default(0.6),
  nose: z.number().min(0.02).max(1).default(0.25),
  bridge: z.object({ z: z.number(), width: z.number().positive(), height: z.number().positive(), length: z.number().positive() }).optional(),
  wings: z.array(wing).default([]),
  pods: z.array(pod).default([]),
  engines: z.array(engine).min(1),
  /** A lit mouth in the hull. */
  hangar: z.object({ at, size: at }).optional(),
  /** Placed on whatever surface lies at this station and angle. 0 is the top, 90 starboard. */
  turrets: z.array(z.object({ id: z.string(), z: z.number(), angle: z.number(), size: z.number().positive() })).default([]),
  seed: z.number().int().default(1),
});
export type CapitalShape = z.infer<typeof capitalShapeSchema>;

export const objectShapeSchema = z.object({
  kind: z.literal('object'),
  form: z.enum(['pod', 'crate', 'beacon', 'mine', 'station', 'relay', 'node', 'wreck']),
  size: z.number().positive(),
  seed: z.number().int().default(1),
});
export type ObjectShape = z.infer<typeof objectShapeSchema>;

export const shapeSchema = z.discriminatedUnion('kind', [fighterShapeSchema, capitalShapeSchema, objectShapeSchema]);
