import { Color, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Vector3, WebGLCubeRenderTarget, type WebGLRenderer } from 'three';
import type { EnvironmentDef } from '@/data/schemas';
import { FullscreenPass } from '../rendering/passes/FullscreenPass';
import { nebulaBakeFrag } from '../shaders';

/**
 * Paints the nebula into a cubemap one face per call. The shader is far too expensive to run
 * per frame, and a static sky costs one texture fetch. Mips double as blurry reflections.
 */
export class NebulaBaker {
  readonly target: WebGLCubeRenderTarget;
  private readonly pass: FullscreenPass;
  private face = 0;

  constructor(def: EnvironmentDef['nebula'], size: number) {
    this.target = new WebGLCubeRenderTarget(size, {
      type: HalfFloatType,
      generateMipmaps: true,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      depthBuffer: false,
    });
    this.pass = new FullscreenPass({
      name: 'NebulaBake',
      fragmentShader: nebulaBakeFrag,
      uniforms: {
        uFace: { value: 0 },
        uSeed: { value: def.seed },
        uDensity: { value: def.density },
        uVoid: { value: new Color(def.void) },
        uDeep: { value: new Color(def.deep) },
        uBody: { value: new Color(def.body) },
        uWarm: { value: new Color(def.warm) },
        uBright: { value: new Color(def.bright) },
        uCool: { value: new Color(def.cool) },
        uCore: { value: new Vector3().fromArray(def.coreDirection) },
      },
    });
  }

  get done(): boolean {
    return this.face >= 6;
  }

  get progress(): number {
    return this.face / 6;
  }

  bakeNextFace(renderer: WebGLRenderer): void {
    if (this.done) return;
    this.pass.material.uniforms.uFace!.value = this.face;
    this.pass.render(renderer, this.target, this.face);
    this.face++;
    if (this.done) this.pass.dispose();
  }

  dispose(): void {
    if (!this.done) this.pass.dispose();
    this.target.dispose();
  }
}
