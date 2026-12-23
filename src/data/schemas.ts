import { z } from 'zod';
import { shapeSchema } from './shapes';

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
export const vec3 = z.tuple([z.number(), z.number(), z.number()]);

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

const positive3 = z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]);

/** Axis triples are pitch, yaw, roll. Tonnes, kilonewtons, metres, seconds: thrust / mass is m/s². */
export const flightSchema = z.object({
  mass: z.number().positive(),
  maxSpeed: z.number().positive(),
  mainThrust: z.number().positive(),
  retroThrust: z.number().positive(),
  /** Manoeuvring thrust that turns momentum toward the nose. Low values drift. */
  lateralThrust: z.number().positive(),
  rotationalInertia: positive3,
  torque: positive3,
  turnRateDeg: positive3,
  /** Fraction of maxSpeed at which the ship turns best. */
  cornerSpeed: z.number().min(0.05).max(0.95),
  boost: z.object({
    speed: z.number().min(1),
    thrust: z.number().min(1),
    turn: z.number().positive().max(1),
    seconds: z.number().positive(),
    rechargeSeconds: z.number().positive(),
    rechargeDelay: z.number().nonnegative(),
  }),
});

export const durabilitySchema = z.object({
  hull: z.number().positive(),
  shield: z.number().nonnegative(),
  shieldRecharge: z.number().nonnegative(),
  shieldDelay: z.number().nonnegative(),
});

/** Movers use a few spheres; anything flown around uses its exact mesh. */
export const collisionSchema = z.discriminatedUnion('kind', [
  /** Spheres measured from the model when it loads. */
  z.object({ kind: z.literal('auto') }),
  z.object({
    kind: z.literal('spheres'),
    spheres: z.array(z.object({ at: vec3, radius: z.number().positive() })).min(1),
  }),
  z.object({ kind: z.literal('mesh') }),
]);

const factor = z.number().min(0);
const weaponBase = {
  id: z.string().min(1),
  name: z.string().min(1),
  damage: z.number().positive(),
  /** Multipliers against shield and hull. */
  shieldFactor: factor,
  hullFactor: factor,
  /** Sound played on firing. */
  sound: z.string(),
  /** Metres per second, on top of the firing ship's own velocity. */
  speed: z.number().positive(),
  /** Seconds of system failure each hit adds. */
  disrupt: z.number().nonnegative().default(0),
  /** Smallest mount that takes it: 1 light, 2 medium, 3 heavy. */
  size: z.number().int().min(1).max(3).default(1),
  /** Credits. Weapons without a price are not sold. */
  price: z.number().int().nonnegative().optional(),
  /** Rank index at which quartermasters release it. */
  rank: z.number().int().nonnegative().default(0),
  description: z.string().default(''),
};

export const gunSchema = z.object({
  ...weaponBase,
  kind: z.literal('gun'),
  range: z.number().positive(),
  /** For the whole mount group, which fires its hardpoints in turn. */
  shotsPerSecond: z.number().positive().max(60),
  /** Capacitor drawn per shot. */
  energy: z.number().nonnegative(),
  spreadDeg: z.number().nonnegative(),
  /** How far the mounts can swing from straight ahead to meet a lead point. */
  gimbalDeg: z.number().nonnegative(),
  bolt: z.object({ color: hex, radius: z.number().positive(), length: z.number().positive() }),
});

export const missileSchema = z.object({
  ...weaponBase,
  kind: z.literal('missile'),
  guidance: z.enum(['none', 'seeking']),
  blastRadius: z.number().positive(),
  /** Detonates when a target passes this close. */
  fuse: z.number().positive(),
  acceleration: z.number().positive(),
  turnRateDeg: z.number().nonnegative(),
  life: z.number().positive(),
  lockSeconds: z.number().nonnegative(),
  lockConeDeg: z.number().nonnegative(),
  lockRange: z.number().nonnegative(),
  reloadSeconds: z.number().positive(),
  /** What its seeker will lock. */
  targets: z.enum(['any', 'fighter', 'capital']).default('any'),
  /** Space each round takes on a rail; a mount's capacity divided by this is its ammunition. */
  bulk: z.number().positive().default(1),
});

export const weaponSchema = z.discriminatedUnion('kind', [gunSchema, missileSchema]);

export const armamentSchema = z.object({
  capacitor: z.number().positive(),
  /** Energy per second. */
  recharge: z.number().positive(),
  decoys: z.number().int().nonnegative(),
  /** What fitted computers do for every weapon aboard. Multipliers. */
  tuning: z.object({ lockRange: z.number().positive(), lockSpeed: z.number().positive(), gimbal: z.number().positive(), spread: z.number().positive() })
    .default({ lockRange: 1, lockSpeed: 1, gimbal: 1, spread: 1 }),
  primary: z.array(z.object({ weapon: z.string(), size: z.number().int().min(1).max(3).default(1), hardpoints: z.array(z.string()).min(1) })),
  secondary: z.array(
    z.object({
      weapon: z.string(),
      size: z.number().int().min(1).max(3).default(1),
      ammo: z.number().int().positive(),
      hardpoints: z.array(z.string()).min(1),
    }),
  ),
});

export const SUBSYSTEMS = ['shields', 'engines', 'command', 'weapons', 'hangar'] as const;
export type SubsystemKind = (typeof SUBSYSTEMS)[number];

/** Systems that can be shot out of a large ship one at a time, and the guns that defend it. */
export const capitalSchema = z.object({
  subsystems: z.array(z.object({ kind: z.enum(SUBSYSTEMS), name: z.string().min(1), at: vec3, radius: z.number().positive(), hull: z.number().positive() })),
  turrets: z.array(
    z.object({
      weapon: z.string(),
      /** Arms every turret hardpoint whose id starts with this. */
      prefix: z.string().min(1),
      hull: z.number().positive(),
      turnRateDeg: z.number().positive(),
      prefers: z.enum(['fighter', 'capital', 'capital-only']),
    }),
  ),
});

export const SHIP_CLASSES = [
  'light-interceptor', 'multirole-fighter', 'heavy-fighter', 'bomber', 'ew-fighter', 'experimental', 'gunship',
  'transport', 'corvette', 'frigate', 'destroyer', 'cruiser', 'battleship', 'carrier', 'station', 'object',
] as const;
export type ShipClass = (typeof SHIP_CLASSES)[number];

export const shipSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  faction: z.string().min(1),
  class: z.enum(SHIP_CLASSES),
  role: z.string().min(1),
  lengthMeters: z.number().positive(),
  model: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('procedural'), id: z.string().min(1) }),
    /** Drawn by a faction's kit from a shape given in the ship's own file. */
    z.object({ kind: z.literal('kit'), style: z.enum(['terran', 'veyr', 'sylari', 'kharad', 'ancient']), shape: shapeSchema }),
    z.object({ kind: z.literal('glb'), url: z.string().min(1), scale: z.number().positive().default(1) }),
  ]),
  render: z.object({
    inkClass: z.enum(INK_CLASSES),
    panelScale: z.number().positive(),
    panelLine: z.number().positive(),
  }),
  engine: z.object({ plumeLength: z.number().positive(), plumeRadius: z.number().positive() }),
  flight: flightSchema,
  durability: durabilitySchema,
  collision: collisionSchema,
  camera: z.object({
    /** Ship space, metres. */
    chaseOffset: vec3,
    chaseLook: vec3,
    chaseFov: z.number().min(20).max(110),
    cockpitFov: z.number().min(20).max(110),
    /** Interior model id. Without one the cockpit view is an unframed nose camera. */
    cockpit: z.string().optional(),
  }),
  weapons: armamentSchema.optional(),
  capital: capitalSchema.optional(),
  /** How visible it is to radar and missiles. 1 is an ordinary fighter. */
  signature: z.number().min(0.1).max(4).default(1),
  /** 0..1, how much it slows missile locks on itself and friends nearby. */
  jamming: z.number().min(0).max(0.9).default(0),
  /** Share of hull damage its armour turns aside. */
  deflect: z.number().min(0).max(0.6).default(0),
  /** Metres at which it notices an ordinary fighter. */
  radar: z.number().positive().default(3200),
  /** Power available to fitted modules. */
  power: z.number().nonnegative().default(10),
  description: z.string().default(''),
  /** Present on ships a pilot can buy. */
  market: z.object({ price: z.number().int().nonnegative(), rank: z.number().int().nonnegative() }).optional(),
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

const beltShape = {
  count: z.number().int().nonnegative(),
  seed: z.number().int(),
  inner: z.number().nonnegative(),
  outer: z.number().positive(),
  minSize: z.number().positive(),
  maxSize: z.number().positive(),
  thickness: z.number().positive(),
};

export const beltSchema = z.object({ center: vec3, ...beltShape });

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
    ...beltShape,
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

/** How a faction's fighter pilots go about it. Difficulty decides how well. */
export const doctrineSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** Opens fire inside this, metres. */
  engageRange: z.number().positive(),
  /** Breaks off a pass inside this. */
  breakRange: z.number().positive(),
  attackSeconds: z.number().positive(),
  extendSeconds: z.tuple([z.number(), z.number()]),
  evadeSeconds: z.tuple([z.number(), z.number()]),
  burstSeconds: z.number().positive(),
  burstPause: z.number().nonnegative(),
  /** Pilots waiting their turn hold about this far from the target. */
  standoff: z.number().positive(),
  /** Slots relative to the leader, metres. */
  formation: z.array(vec3).min(1),
  /** Disengages to recover shields below this hull fraction. */
  withdrawHull: z.number().min(0).max(1),
  /** The whole group shoots at one ship. Otherwise each pair picks its own. */
  focus: z.boolean().default(true),
});

/** Changes how enemies decide, react and aim. Never their hull, shields or engines. */
export const difficultySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  order: z.number().int(),
  /** Seconds before a pilot responds to a threat. */
  reaction: z.number().nonnegative(),
  aimErrorDeg: z.number().nonnegative(),
  /** 0..1, how hard they fly. */
  nerve: z.number().min(0).max(1),
  /** How many press the attack at once; the rest hold off. */
  attackers: z.number().int().positive(),
  missileSeconds: z.number().positive(),
  /** Chances of answering a gun threat and a missile. */
  evade: z.number().min(0).max(1),
  decoy: z.number().min(0).max(1),
  /** Share of incoming damage the player's own ship takes. Everyone else always takes all of it. */
  harm: z.number().positive().max(1),
});

export const encounterSchema = z.object({
  name: z.string().min(1),
  waves: z
    .array(
      z.object({
        /** Seconds of quiet before it arrives. */
        delay: z.number().nonnegative(),
        groups: z
          .array(
            z.object({
              ship: z.string(),
              count: z.number().int().positive(),
              doctrine: z.string(),
              distance: z.number().positive(),
              /** From the player's nose: right, up. */
              bearingDeg: z.tuple([z.number(), z.number()]),
            }),
          )
          .min(1),
      }),
    )
    .min(1),
});

/** A flyable place: what is there, where the player starts, and the nav course through it. */
export const sectorSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  environment: z.string().min(1),
  lighting: z.string().min(1),
  spawn: z.object({ position: vec3, yawDeg: z.number() }),
  /** Metres from the origin before the pilot is warned; recalled at 1.5 times this. */
  boundary: z.number().positive(),
  ships: z.array(
    z.object({ id: z.string().min(1), ship: z.string().min(1), position: vec3, rotationDeg: vec3, throttle: z.number().min(0).max(1) }),
  ),
  belts: z.array(beltSchema),
  encounter: encounterSchema.optional(),
  course: z.object({
    name: z.string().min(1),
    /** Radius kept free of rock along the whole line, metres. */
    clearance: z.number().positive(),
    medals: z
      .object({ gold: z.number().positive(), silver: z.number().positive(), bronze: z.number().positive() })
      .refine((m) => m.gold < m.silver && m.silver < m.bronze, 'medal times must increase from gold to bronze'),
    gates: z.array(z.object({ anchor: z.string().optional(), position: vec3, radius: z.number().positive() })).min(2),
  }).optional(),
});

export const ACTIONS = [
  'pitchUp',
  'pitchDown',
  'yawLeft',
  'yawRight',
  'rollLeft',
  'rollRight',
  'throttleUp',
  'throttleDown',
  'fullThrottle',
  'fullStop',
  'boost',
  'glide',
  'firePrimary',
  'fireSecondary',
  'decoy',
  'cycleSecondary',
  'targetAhead',
  'targetNext',
  'targetPart',
  'orderAttack',
  'orderDefend',
  'orderEngage',
  'orderReport',
  'orderWithdraw',
  'toggleView',
  'restart',
  'pause',
] as const;
export type Action = (typeof ACTIONS)[number];

/** `KeyW` style key codes, `Mouse2`, `Pad:b7` (button) or `Pad:a1-` (half an axis). */
export const inputCode = z.string().regex(/^(Pad:b\d+|Pad:a\d+[+-]|Mouse\d|[A-Z][A-Za-z0-9]*)$/, 'not an input code');
const codes = z.array(inputCode);
export const bindingsSchema = z.object({
  pitchUp: codes,
  pitchDown: codes,
  yawLeft: codes,
  yawRight: codes,
  rollLeft: codes,
  rollRight: codes,
  throttleUp: codes,
  throttleDown: codes,
  fullThrottle: codes,
  fullStop: codes,
  boost: codes,
  glide: codes,
  firePrimary: codes,
  fireSecondary: codes,
  decoy: codes,
  cycleSecondary: codes,
  targetAhead: codes,
  targetNext: codes,
  targetPart: codes,
  orderAttack: codes,
  orderDefend: codes,
  orderEngage: codes,
  orderReport: codes,
  orderWithdraw: codes,
  toggleView: codes,
  restart: codes,
  pause: codes,
} satisfies Record<Action, typeof codes>);
export const bindingSetSchema = z.object({ id: z.string().min(1), bindings: bindingsSchema });

/** Graphics lab staging: who is in frame, from where, and what is happening. */
export const labShotSchema = z.object({
  id: z.string().regex(/^[a-z-]+$/),
  name: z.string().min(1),
  caption: z.string().min(1),
  subject: z.enum(['fighter', 'capital', 'capital-only']),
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
export type FlightDef = z.infer<typeof flightSchema>;
export type DurabilityDef = z.infer<typeof durabilitySchema>;
export type BeltDef = z.infer<typeof beltSchema>;
export type SectorDef = z.infer<typeof sectorSchema>;
export type Bindings = z.infer<typeof bindingsSchema>;
const toneFilterSchema = z.object({ type: z.enum(['lowpass', 'highpass', 'bandpass']), from: z.number().positive(), to: z.number().positive(), q: z.number().positive() });

/** A sound is a stack of short synthesised layers, so there are no audio files to license or load. */
export const soundSetSchema = z.object({
  id: z.string().min(1),
  sounds: z.record(
    z.string(),
    z.object({
      layers: z
        .array(
          z.object({
            wave: z.enum(['sine', 'triangle', 'square', 'sawtooth', 'noise']),
            /** Pitch sweep in Hz. Ignored by noise. */
            from: z.number().nonnegative(),
            to: z.number().nonnegative(),
            seconds: z.number().positive(),
            gain: z.number().positive().max(1),
            attack: z.number().positive().optional(),
            delay: z.number().nonnegative().optional(),
            filter: toneFilterSchema.optional(),
          }),
        )
        .min(1),
      /** Least time between two of these, so bursts do not pile up. */
      spacing: z.number().positive(),
    }),
  ),
});
/** A score: which chords, in which scale, at what pace. Music.ts plays it. */
export const themeSchema = z.object({
  id: z.string().min(1),
  bpm: z.number().min(50).max(180),
  /** MIDI note of the lowest tonic. */
  root: z.number().int().min(24).max(60),
  scale: z.array(z.number().int().min(0).max(11)).min(5),
  /** Scale degree of each bar's chord, from 1. */
  bars: z.array(z.number().int().min(1).max(7)).min(1),
  /** Scale steps from the tonic, a beat each. */
  motif: z.array(z.number().int()).min(1),
  wave: z.enum(['sawtooth', 'square', 'triangle']),
});
export type ThemeDef = z.infer<typeof themeSchema>;
export type SoundSetDef = z.infer<typeof soundSetSchema>;
export type SoundDef = SoundSetDef['sounds'][string];

export type WeaponDef = z.infer<typeof weaponSchema>;
export type GunDef = z.infer<typeof gunSchema>;
export type MissileDef = z.infer<typeof missileSchema>;
export type ArmamentDef = z.infer<typeof armamentSchema>;
export type DoctrineDef = z.infer<typeof doctrineSchema>;
export type DifficultyDef = z.infer<typeof difficultySchema>;
export type EncounterDef = z.infer<typeof encounterSchema>;
