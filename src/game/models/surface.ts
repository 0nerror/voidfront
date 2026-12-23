import { SLOT_NAMES, type SlotName } from '@/data/schemas';

/** Shader detail patterns. Order must match the PATTERN_* constants in toon.frag.glsl. */
export const PATTERNS = ['plain', 'panels', 'windows', 'hazard', 'louvers', 'veins', 'rock'] as const;
export type PatternName = (typeof PATTERNS)[number];

export interface Paint {
  slot: SlotName;
  pattern: PatternName;
}

export const paint = (slot: SlotName, pattern: PatternName = 'plain'): Paint => ({ slot, pattern });

/** Packed into the `aSlot` vertex attribute: slot in the low 3 bits, pattern above. */
export const encodePaint = (p: Paint): number => SLOT_NAMES.indexOf(p.slot) + PATTERNS.indexOf(p.pattern) * 8;

export function decodePaint(code: number): Paint {
  const slot = SLOT_NAMES[code & 7];
  const pattern = PATTERNS[code >> 3];
  if (!slot || !pattern) throw new Error(`Invalid surface code ${code}`);
  return { slot, pattern };
}

/** Parse a GLB material name such as "primary", "secondary_panels" or "glass.001". */
export function paintFromMaterialName(name: string): Paint {
  const [slotPart = '', patternPart = 'plain'] = name.toLowerCase().replace(/\.\d+$/, '').split('_');
  const slot = SLOT_NAMES.find((s) => s === slotPart);
  const pattern = PATTERNS.find((p) => p === patternPart);
  if (!slot) throw new Error(`GLB material "${name}" does not start with a slot name (${SLOT_NAMES.join(', ')})`);
  if (!pattern) throw new Error(`GLB material "${name}" uses unknown pattern "${patternPart}"`);
  return { slot, pattern };
}
