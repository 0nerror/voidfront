import {
  Color,
  DepthTexture,
  FloatType,
  HalfFloatType,
  LinearFilter,
  NearestFilter,
  NoToneMapping,
  PerspectiveCamera,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { gradeFrag, inkFrag } from '../shaders';
import { BloomPass } from './passes/BloomPass';
import { FullscreenPass } from './passes/FullscreenPass';
import { RenderLayer } from './RenderLayers';
import { SharedUniforms } from './SharedUniforms';
import { SunShadows } from './SunShadows';

export interface FrameStats {
  drawCalls: number;
  triangles: number;
  width: number;
  height: number;
}

/**
 * Frame graph:
 *   shadows -> backdrop + world into [colour | ink data] -> ink -> glow -> bloom -> grade -> FXAA
 *
 * Glow is drawn after ink on purpose: engine light spills over linework, and the outline
 * shader never tries to trace something that has no surface.
 */
export class RenderPipeline {
  readonly renderer: WebGLRenderer;
  readonly shared = new SharedUniforms();
  /** Astronomical objects. Rendered with camera rotation and tiny parallax, then depth-cleared. */
  readonly backdrop = new Scene();
  readonly world = new Scene();
  readonly shadows: SunShadows;
  readonly stats: FrameStats = { drawCalls: 0, triangles: 0, width: 0, height: 0 };

  private readonly gbuffer: WebGLRenderTarget;
  private readonly lit: WebGLRenderTarget;
  private readonly graded: WebGLRenderTarget;
  private readonly bloom = new BloomPass();
  private readonly ink: FullscreenPass;
  private readonly grade: FullscreenPass;
  private readonly fxaa: FullscreenPass;
  private readonly skyCamera = new PerspectiveCamera();
  private readonly clear = new Color(0, 0, 0);

  constructor(canvas: HTMLCanvasElement, shadowSize = 2048) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.info.autoReset = false;
    this.shadows = new SunShadows(this.shared, shadowSize);

    const depthTexture = new DepthTexture(4, 4, FloatType);
    this.gbuffer = new WebGLRenderTarget(4, 4, {
      count: 2,
      type: HalfFloatType,
      format: RGBAFormat,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      depthTexture,
    });
    this.lit = new WebGLRenderTarget(4, 4, {
      type: HalfFloatType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthTexture: new DepthTexture(4, 4, FloatType),
    });
    this.graded = new WebGLRenderTarget(4, 4, {
      type: UnsignedByteType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: false,
    });

    const [color, inkData] = this.gbuffer.textures;
    this.ink = new FullscreenPass({
      name: 'Ink',
      fragmentShader: inkFrag,
      writeDepth: true,
      uniforms: {
        tColor: { value: color },
        tInk: { value: inkData },
        tDepth: { value: depthTexture },
        uTexel: { value: new Vector2() },
        uPixelScale: this.shared.frame.uPixelScale,
        uThickness: { value: 1 },
        uContourWidth: { value: new Vector4(0, 1.5, 2.6, 3.0) },
        uCreaseWidth: { value: new Vector4(0, 0.7, 0.8, 0.8) },
        uCreaseFade: { value: new Vector4(1, 60000, 95, 1500) },
        uContourFade: { value: new Vector4(1, 60000, 130, 2600) },
        uInkColor: { value: new Color('#070512') },
        uInkOnly: { value: 0 },
      },
    });
    this.grade = new FullscreenPass({
      name: 'Grade',
      fragmentShader: gradeFrag,
      uniforms: {
        tColor: { value: this.lit.texture },
        tBloom: { value: null },
        uResolution: this.shared.frame.uResolution,
        uPixelScale: this.shared.frame.uPixelScale,
        uTime: this.shared.frame.uTime,
        uBloom: { value: 0.75 },
        uExposure: { value: 1 },
        uSaturation: { value: 1.12 },
        uSpeedLines: { value: 0 },
        uPaper: { value: 1 },
        uMisprint: { value: 0.5 },
      },
    });
    const fxaaMaterial = new ShaderMaterial({
      name: 'FXAA',
      vertexShader: FXAAShader.vertexShader,
      fragmentShader: FXAAShader.fragmentShader,
    });
    this.fxaa = new FullscreenPass({
      name: 'FXAA',
      fragmentShader: '',
      material: fxaaMaterial,
      uniforms: { tDiffuse: { value: this.graded.texture }, resolution: { value: new Vector2() } },
    });
  }

  set outlineThickness(v: number) {
    this.ink.material.uniforms.uThickness!.value = v;
  }
  set inkOnly(v: boolean) {
    this.ink.material.uniforms.uInkOnly!.value = v ? 1 : 0;
  }
  set bloomStrength(v: number) {
    this.grade.material.uniforms.uBloom!.value = v;
  }
  set exposure(v: number) {
    this.grade.material.uniforms.uExposure!.value = v;
  }
  set speedLines(v: number) {
    this.grade.material.uniforms.uSpeedLines!.value = v;
  }
  set paper(v: number) {
    this.grade.material.uniforms.uPaper!.value = v;
    this.grade.material.uniforms.uMisprint!.value = v * 0.5;
  }

  /** `renderScale` multiplies device pixels; values above 1 supersample. */
  setSize(cssWidth: number, cssHeight: number, devicePixelRatio: number, renderScale: number): void {
    this.renderer.setPixelRatio(devicePixelRatio);
    this.renderer.setSize(cssWidth, cssHeight, false);
    const w = Math.max(16, Math.round(cssWidth * devicePixelRatio * renderScale));
    const h = Math.max(16, Math.round(cssHeight * devicePixelRatio * renderScale));
    if (w === this.stats.width && h === this.stats.height) return;
    this.stats.width = w;
    this.stats.height = h;
    this.gbuffer.setSize(w, h);
    this.lit.setSize(w, h);
    this.graded.setSize(w, h);
    this.bloom.setSize(w, h);
    this.shared.frame.uResolution.value.set(w, h);
    this.shared.frame.uPixelScale.value = Math.max(0.5, Math.min(w / 1.6, h) / 1080);
    (this.ink.material.uniforms.uTexel!.value as Vector2).set(1 / w, 1 / h);
    (this.fxaa.material.uniforms.resolution!.value as Vector2).set(1 / w, 1 / h);
  }

  render(camera: PerspectiveCamera): void {
    const r = this.renderer;
    r.info.reset();
    this.world.updateMatrixWorld();
    this.shadows.render(r, this.world);

    r.setClearColor(this.clear, 0);
    this.syncSkyCamera(camera);
    r.setRenderTarget(this.gbuffer);
    r.clear(true, true, false);
    r.render(this.backdrop, this.skyCamera);
    r.clear(false, true, false);
    camera.layers.set(RenderLayer.Solid);
    r.render(this.world, camera);

    r.setRenderTarget(this.lit);
    r.clear(true, true, false);
    this.ink.render(r, this.lit);
    camera.layers.set(RenderLayer.Glow);
    r.setRenderTarget(this.lit);
    r.render(this.world, camera);

    this.bloom.render(r, this.lit.texture);
    this.grade.material.uniforms.tBloom!.value = this.bloom.texture;
    this.grade.render(r, this.graded);
    this.fxaa.render(r, null);

    this.stats.drawCalls = r.info.render.calls;
    this.stats.triangles = r.info.render.triangles;
  }

  dispose(): void {
    this.shadows.dispose();
    for (const t of [this.gbuffer, this.lit]) t.depthTexture?.dispose();
    this.gbuffer.dispose();
    this.lit.dispose();
    this.graded.dispose();
    this.bloom.dispose();
    this.ink.dispose();
    this.grade.dispose();
    this.fxaa.dispose();
    this.renderer.dispose();
  }

  private syncSkyCamera(camera: PerspectiveCamera): void {
    const s = this.skyCamera;
    s.fov = camera.fov;
    s.aspect = camera.aspect;
    s.near = 1;
    s.far = 3000;
    s.quaternion.copy(camera.quaternion);
    s.position.copy(camera.position).multiplyScalar(0.004);
    s.updateProjectionMatrix();
    s.updateMatrixWorld();
  }
}
