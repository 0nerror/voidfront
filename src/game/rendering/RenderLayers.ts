/** Three.js layer assignments. The pipeline draws each layer in its own pass. */
export const RenderLayer = {
  /** Opaque, ink-writing geometry. */
  Solid: 0,
  /** Additive / blended effects, drawn after ink so glow sits over the linework. */
  Glow: 1,
  /** Shadow casters for cascade 0 (fighters around the camera focus). */
  CastNear: 2,
  /** Shadow casters for cascade 1 (capital ships). */
  CastFar: 3,
} as const;
