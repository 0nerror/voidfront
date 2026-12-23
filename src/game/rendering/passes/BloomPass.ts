import { HalfFloatType, LinearFilter, Vector2, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three';
import { bloomDownFrag, bloomUpFrag } from '../../shaders';
import { FullscreenPass } from './FullscreenPass';

/** Progressive down/up-sample bloom. Only values above 1.0 (emitters, never lit paint) glow. */
export class BloomPass {
  private down: WebGLRenderTarget[] = [];
  private up: WebGLRenderTarget[] = [];
  private readonly downPass = new FullscreenPass({
    name: 'BloomDown',
    fragmentShader: bloomDownFrag,
    uniforms: { tMap: { value: null }, uTexel: { value: new Vector2() }, uThreshold: { value: 0 } },
  });
  private readonly upPass = new FullscreenPass({
    name: 'BloomUp',
    fragmentShader: bloomUpFrag,
    uniforms: { tMap: { value: null }, tBase: { value: null }, uTexel: { value: new Vector2() }, uMix: { value: 0.62 } },
  });

  constructor(private readonly levels = 6) {}

  get texture(): Texture {
    const first = this.up[0];
    if (!first) throw new Error('BloomPass used before setSize');
    return first.texture;
  }

  setSize(width: number, height: number): void {
    this.releaseTargets();
    for (let i = 0; i < this.levels; i++) {
      const w = Math.max(2, width >> (i + 1));
      const h = Math.max(2, height >> (i + 1));
      const make = () =>
        new WebGLRenderTarget(w, h, {
          type: HalfFloatType,
          minFilter: LinearFilter,
          magFilter: LinearFilter,
          depthBuffer: false,
        });
      this.down.push(make());
      if (i < this.levels - 1) this.up.push(make());
    }
  }

  render(renderer: WebGLRenderer, source: Texture): void {
    const du = this.downPass.material.uniforms;
    let input = source;
    this.down.forEach((target, i) => {
      du.tMap!.value = input;
      du.uThreshold!.value = i === 0 ? 1.0 : 0;
      (du.uTexel!.value as Vector2).set(0.5 / target.width, 0.5 / target.height);
      this.downPass.render(renderer, target);
      input = target.texture;
    });
    const uu = this.upPass.material.uniforms;
    for (let i = this.up.length - 1; i >= 0; i--) {
      const target = this.up[i]!;
      const smaller = i === this.up.length - 1 ? this.down[i + 1]! : this.up[i + 1]!;
      uu.tMap!.value = smaller.texture;
      uu.tBase!.value = this.down[i]!.texture;
      (uu.uTexel!.value as Vector2).set(0.5 / smaller.width, 0.5 / smaller.height);
      this.upPass.render(renderer, target);
    }
  }

  dispose(): void {
    this.releaseTargets();
    this.downPass.dispose();
    this.upPass.dispose();
  }

  private releaseTargets(): void {
    for (const t of [...this.down, ...this.up]) t.dispose();
    this.down = [];
    this.up = [];
  }
}
