import { Color, Vector4 } from 'three';
import { SLOT_NAMES, type Livery } from '@/data/schemas';

export interface Ramp {
  deep: Color;
  mid: Color;
  lit: Color;
  high: Color;
}

/**
 * Derive four painted tones from one base colour. Shadows travel toward the faction's shadow
 * tint, never toward grey, which is what keeps dark areas looking coloured-in.
 */
export function buildRamp(base: string, shadowTint: string, lightTint: string): Ramp {
  const lit = new Color(base);
  const shade = new Color(shadowTint);
  const light = new Color(lightTint);
  const mid = lit.clone().multiplyScalar(0.44).lerp(shade.clone().multiplyScalar(1.5), 0.3);
  const deep = lit.clone().multiplyScalar(0.11).lerp(shade, 0.62);
  const high = lit.clone().multiplyScalar(1.12).lerp(light, 0.52);
  return { deep, mid, lit, high };
}

export interface LiveryUniforms {
  ramp: Color[];
  surface: Vector4[];
}

export function buildLivery(livery: Livery): LiveryUniforms {
  const ramp: Color[] = [];
  const surface: Vector4[] = [];
  for (const name of SLOT_NAMES) {
    const slot = livery.slots[name];
    const r = buildRamp(slot.base, livery.shadowTint, livery.lightTint);
    ramp.push(r.deep, r.mid, r.lit, r.high);
    surface.push(new Vector4(slot.spec, slot.reflect, slot.emissive, 0));
  }
  return { ramp, surface };
}
