import {
  Color,
  DepthTexture,
  FloatType,
  GLSL3,
  LessEqualCompare,
  LinearFilter,
  Matrix4,
  OrthographicCamera,
  ShaderMaterial,
  Vector3,
  WebGLRenderTarget,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { depthFrag, depthVert } from '../shaders';
import { RenderLayer } from './RenderLayers';
import type { SharedUniforms } from './SharedUniforms';

interface Cascade {
  target: WebGLRenderTarget;
  camera: OrthographicCamera;
  radius: number;
  focus: Vector3;
  matrix: Matrix4;
}

const WHITE = new Color(1, 1, 1);

/**
 * Two fixed-purpose sun shadow maps: a tight one following the camera's focus so a wing can
 * throw a crisp shadow on a fuselage, and a wide one for the nearest capital ship.
 */
export class SunShadows {
  private readonly cascades: [Cascade, Cascade];
  private readonly material = new ShaderMaterial({
    name: 'VoidfrontShadowDepth',
    glslVersion: GLSL3,
    vertexShader: depthVert,
    fragmentShader: depthFrag,
    colorWrite: false,
  });
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly offset = new Vector3();

  constructor(
    private readonly shared: SharedUniforms,
    size: number,
  ) {
    this.cascades = [this.createCascade(size, 34, RenderLayer.CastNear), this.createCascade(size, 460, RenderLayer.CastFar)];
    shared.shadow.uShadowMap0.value = this.cascades[0].target.depthTexture;
    shared.shadow.uShadowMap1.value = this.cascades[1].target.depthTexture;
    shared.shadow.uShadowMatrix0.value = this.cascades[0].matrix;
    shared.shadow.uShadowMatrix1.value = this.cascades[1].matrix;
    shared.shadow.uShadowTexel.value.set((34 * 2.4) / size, (460 * 2.4) / size);
  }

  setFocus(cascade: 0 | 1, position: Vector3): void {
    this.cascades[cascade].focus.copy(position);
  }

  render(renderer: WebGLRenderer, scene: Scene): void {
    const previousOverride = scene.overrideMaterial;
    const sun = this.shared.light.uSunDir.value;
    scene.overrideMaterial = this.material;
    renderer.setClearColor(WHITE, 1);
    for (const c of this.cascades) {
      this.place(c, sun);
      renderer.setRenderTarget(c.target);
      renderer.clear(true, true, false);
      renderer.render(scene, c.camera);
      c.matrix.multiplyMatrices(c.camera.projectionMatrix, c.camera.matrixWorldInverse);
    }
    scene.overrideMaterial = previousOverride;
  }

  dispose(): void {
    for (const c of this.cascades) {
      c.target.depthTexture?.dispose();
      c.target.dispose();
    }
    this.material.dispose();
  }

  private place(c: Cascade, sun: Vector3): void {
    const cam = c.camera;
    cam.position.copy(sun).multiplyScalar(c.radius * 2);
    cam.up.set(0, 1, 0);
    if (Math.abs(sun.y) > 0.98) cam.up.set(0, 0, 1);
    cam.lookAt(0, 0, 0);
    // Snap the focus to whole shadow texels so edges do not crawl while the ship moves.
    cam.updateMatrix();
    this.right.setFromMatrixColumn(cam.matrix, 0);
    this.up.setFromMatrixColumn(cam.matrix, 1);
    const texel = (c.radius * 2) / c.target.width;
    const x = c.focus.dot(this.right);
    const y = c.focus.dot(this.up);
    this.offset
      .copy(c.focus)
      .addScaledVector(this.right, Math.round(x / texel) * texel - x)
      .addScaledVector(this.up, Math.round(y / texel) * texel - y);
    cam.position.add(this.offset);
    cam.updateMatrixWorld(true);
  }

  private createCascade(size: number, radius: number, layer: number): Cascade {
    const depth = new DepthTexture(size, size, FloatType);
    depth.compareFunction = LessEqualCompare;
    depth.minFilter = LinearFilter;
    depth.magFilter = LinearFilter;
    const target = new WebGLRenderTarget(size, size, { depthTexture: depth, generateMipmaps: false });
    const camera = new OrthographicCamera(-radius, radius, radius, -radius, 0.1, radius * 4);
    camera.layers.set(layer);
    return { target, camera, radius, focus: new Vector3(), matrix: new Matrix4() };
  }
}
