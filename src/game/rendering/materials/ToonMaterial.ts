import { GLSL3, ShaderMaterial, type IUniform } from 'three';
import { INK_CLASSES, type InkClass, type Livery } from '@/data/schemas';
import { toonFrag, toonVert } from '../../shaders';
import type { SharedUniforms } from '../SharedUniforms';
import { buildLivery } from './palette';

export interface ToonOptions {
  livery: Livery;
  inkClass: InkClass;
  /** Plate size in metres. */
  panelScale: number;
  /** Half-width of a panel seam in metres. */
  panelLine: number;
  panelContrast?: number;
  rimStrength?: number;
  /** How much screen-tone this surface takes, 0..1. */
  toneAmount?: number;
  /** 0..31. Distinct ids force a contour between touching objects. */
  objectId?: number;
  shadowCascade?: 0 | 1 | -1;
  depthScale?: number;
}

/** The one surface material of the game. Ships, rocks, stations and debris all use it. */
export class ToonMaterial extends ShaderMaterial {
  constructor(shared: SharedUniforms, options: ToonOptions) {
    const { ramp, surface } = buildLivery(options.livery);
    const uniforms: Record<string, IUniform> = {
      ...shared.frame,
      ...shared.light,
      ...shared.shadow,
      uSkyCube: shared.sky.uSkyCube,
      uRamp: { value: ramp },
      uSurface: { value: surface },
      uPanelScale: { value: options.panelScale },
      uPanelLine: { value: options.panelLine },
      uPanelContrast: { value: options.panelContrast ?? 0.16 },
      uRimStrength: { value: options.rimStrength ?? 1 },
      uToneAmount: { value: options.toneAmount ?? 1 },
      uGlowGain: { value: 1 },
      uObjectId: { value: options.objectId ?? 1 },
      uInkClass: { value: INK_CLASSES.indexOf(options.inkClass) },
      uCascade: { value: options.shadowCascade ?? -1 },
      uDepthScale: { value: options.depthScale ?? 1 },
    };
    super({ name: 'VoidfrontToon', glslVersion: GLSL3, vertexShader: toonVert, fragmentShader: toonFrag });
    // Assigned after super(): ShaderMaterial clones nothing here, so shared references survive.
    this.uniforms = uniforms;
  }

  setLivery(livery: Livery): void {
    const { ramp, surface } = buildLivery(livery);
    this.set('uRamp', ramp);
    this.set('uSurface', surface);
  }

  setGlow(gain: number): void {
    this.set('uGlowGain', gain);
  }

  private set(name: string, value: unknown): void {
    const uniform = this.uniforms[name];
    if (!uniform) throw new Error(`ToonMaterial has no uniform ${name}`);
    uniform.value = value;
  }
}
