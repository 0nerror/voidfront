import { Color, CubeTexture, DepthTexture, Matrix4, Vector2, Vector3, type IUniform, type Texture } from 'three';
import type { LightingDef } from '@/data/schemas';

const u = <T>(value: T): IUniform<T> => ({ value });

/**
 * Uniforms every material in the game points at. Materials hold references to these exact
 * objects, so changing the sun once relights ships, planets, smoke and debris together.
 */
export class SharedUniforms {
  readonly frame = {
    uTime: u(0),
    uResolution: u(new Vector2(1, 1)),
    /** Render-target pixels per reference pixel at 1080p. All screen-space styling scales by it. */
    uPixelScale: u(1),
  };

  readonly light = {
    uSunDir: u(new Vector3(0.5, 0.6, 0.4).normalize()),
    uSunColor: u(new Color(1, 1, 1)),
    uAmbientColor: u(new Color(1, 1, 1)),
    uRimDir: u(new Vector3(-0.7, 0.1, -0.6).normalize()),
    uRimColor: u(new Color(0.2, 0.7, 1)),
    uBands: u(new Vector3(-0.12, 0.2, 0.82)),
    uHalftone: u(0.3),
  };

  readonly shadow = {
    uShadowMap0: u<DepthTexture | null>(null),
    uShadowMap1: u<DepthTexture | null>(null),
    uShadowMatrix0: u(new Matrix4()),
    uShadowMatrix1: u(new Matrix4()),
    uShadowTexel: u(new Vector2(0.03, 0.5)),
    uShadowStrength: u(1),
  };

  readonly sky = {
    uSkyCube: u<Texture>(new CubeTexture()),
    uTint: u(new Color(1, 1, 1)),
  };

  applyLighting(def: LightingDef): void {
    this.light.uSunDir.value.fromArray(def.sunDirection).normalize();
    this.light.uSunColor.value.set(def.sunColor).multiplyScalar(def.sunIntensity);
    this.light.uAmbientColor.value.set(def.ambientColor).multiplyScalar(def.ambientIntensity);
    this.light.uRimDir.value.fromArray(def.rimDirection).normalize();
    this.light.uRimColor.value.set(def.rimColor).multiplyScalar(def.rimIntensity);
    this.sky.uTint.value.set(def.nebulaTint);
  }
}
