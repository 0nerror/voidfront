import { z } from 'zod';

/**
 * Runtime-validated content definitions. Every JSON file under /data passes through one of
 * these on load, so a malformed definition fails loudly at boot, not mid-mission.
 */

export const SLOT_NAMES = [
  'primary',
  'secondary',
  'accent',
  'trim',
  'metal',
  'glass',
  'glow',
  'marking',
] as const;
export type SlotName = (typeof SLOT_NAMES)[number];

const hex = z.string().regex(/^#[0-9a-f]{6}$/i, 'expected #rrggbb');
const vec3 = z.tuple([z.number(), z.number(), z.number()]);

const slotPaint = z.object({
  base: hex,
  spec: z.number().min(0).max(1).default(0.2),
  reflect: z.number().min(0).max(1).default(0),
  emissive: z.number().min(0).max(10).default(0),
});

export const liverySchema = z.object({
  shadowTint: hex,
  lightTint: hex,
  slots: z.object({
    primary: slotPaint,
    secondary: slotPaint,
    accent: slotPaint,
    trim: slotPaint,
    metal: slotPaint,
    glass: slotPaint,
    glow: slotPaint,
    marking: slotPaint,
  } satisfies Record<SlotName, typeof slotPaint>),
});

export const enginePaletteSchema = z.object({ core: hex, mid: hex, outer: hex, boost: hex });

export const factionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  short: z.string().min(1),
  creed: z.string().min(1),
  livery: liverySchema,
  engine: enginePaletteSchema,
});

export const INK_CLASSES = ['none', 'backdrop', 'fighter', 'capital'] as const;
export type InkClass = (typeof INK_CLASSES)[number];

export const shipSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  faction: z.string().min(1),
  class: z.enum([
    'light-interceptor',
    'multirole-fighter',
    'heavy-fighter',
    'bomber',
    'ew-fighter',
    'experimental',
    'corvette',
    'frigate',
    'destroyer',
    'cruiser',
    'battleship',
    'carrier',
  ]),
  role: z.string().min(1),
  lengthMeters: z.number().positive(),
  model: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('procedural'), id: z.string().min(1) }),
    z.object({ kind: z.literal('glb'), url: z.string().min(1), scale: z.number().positive().default(1) }),
  ]),
  render: z.object({
    inkClass: z.enum(INK_CLASSES),
    panelScale: z.number().positive(),
    panelLine: z.number().positive(),
  }),
  engine: z.object({ plumeLength: z.number().positive(), plumeRadius: z.number().positive() }),
});

const planetSchema = z.object({
  kind: z.enum(['gas', 'rock']),
  position: vec3,
  radius: z.number().positive(),
  seed: z.number(),
  colors: z.tuple([hex, hex, hex, hex]),
  atmosphere: hex,
  ring: z
    .object({
      inner: z.number().gt(1),
      outer: z.number().gt(1),
      colors: z.tuple([hex, hex]),
      tilt: vec3,
    })
    .refine((r) => r.outer > r.inner, 'ring outer must exceed inner')
    .optional(),
});

export const environmentSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  nebula: z.object({
    seed: z.number(),
    void: hex,
    deep: hex,
    body: hex,
    warm: hex,
    bright: hex,
    cool: hex,
    coreDirection: vec3,
    density: z.number().min(0).max(2),
  }),
  stars: z.object({
    count: z.number().int().positive(),
    heroCount: z.number().int().nonnegative(),
    seed: z.number().int(),
  }),
  sun: z.object({ color: hex, halo: hex, size: z.number().positive() }),
  planets: z.array(planetSchema),
  gate: z.object({ position: vec3, radius: z.number().positive(), rotation: vec3 }).optional(),
  asteroids: z.object({
    count: z.number().int().nonnegative(),
    seed: z.number().int(),
    inner: z.number().nonnegative(),
    outer: z.number().positive(),
    minSize: z.number().positive(),
    maxSize: z.number().positive(),
    thickness: z.number().positive(),
    rock: z.object({ base: hex, vein: hex, shadowTint: hex, lightTint: hex }),
  }),
  dust: z.object({ count: z.number().int().nonnegative(), radius: z.number().positive() }),
});

export const lightingSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  note: z.string(),
  sunDirection: vec3,
  sunColor: hex,
  sunIntensity: z.number().positive(),
  ambientColor: hex,
  ambientIntensity: z.number().nonnegative(),
  rimDirection: vec3,
  rimColor: hex,
  rimIntensity: z.number().nonnegative(),
  nebulaTint: hex,
  exposure: z.number().positive(),
});

/** Graphics lab staging: who is in frame, from where, and what is happening. */
export const labShotSchema = z.object({
  id: z.string().regex(/^[a-z-]+$/),
  name: z.string().min(1),
  caption: z.string().min(1),
  subject: z.enum(['fighter', 'capital']),
  /** Position along the demo flight path, 0..1 */
  start: z.number().min(0).max(1),
  speed: z.number().nonnegative(),
  skirmish: z.boolean(),
  camera: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('orbit'),
      distance: z.number().positive(),
      yawDeg: z.number(),
      pitchDeg: z.number(),
      fov: z.number().min(15).max(100),
      minDistance: z.number().positive(),
      maxDistance: z.number().positive(),
      drift: z.number(),
    }),
    z.object({ kind: z.literal('chase'), offset: vec3, look: vec3, fov: z.number().min(15).max(100) }),
  ]),
});

export type LabShotDef = z.infer<typeof labShotSchema>;
export type Livery = z.infer<typeof liverySchema>;
export type EnginePalette = z.infer<typeof enginePaletteSchema>;
export type FactionDef = z.infer<typeof factionSchema>;
export type ShipDef = z.infer<typeof shipSchema>;
export type PlanetDef = z.infer<typeof planetSchema>;
export type EnvironmentDef = z.infer<typeof environmentSchema>;
export type LightingDef = z.infer<typeof lightingSchema>;
