import {
  BufferGeometry,
  Float32BufferAttribute,
  GLSL3,
  Mesh,
  NoBlending,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  type IUniform,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { fullscreenVert } from '../../shaders';

const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

/** One oversized triangle and one material. */
export class FullscreenPass {
  readonly material: ShaderMaterial;
  private readonly scene = new Scene();
  private readonly geometry = new BufferGeometry();

  constructor(options: {
    name: string;
    fragmentShader: string;
    uniforms: Record<string, IUniform>;
    writeDepth?: boolean;
    material?: ShaderMaterial;
  }) {
    this.geometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.geometry.setAttribute('uv', new Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.material =
      options.material ??
      new ShaderMaterial({
        name: options.name,
        glslVersion: GLSL3,
        vertexShader: fullscreenVert,
        fragmentShader: options.fragmentShader,
        blending: NoBlending,
      });
    this.material.uniforms = options.uniforms;
    // depthWrite needs the depth test enabled in GL; the pass always wins into a cleared buffer.
    this.material.depthWrite = options.writeDepth ?? false;
    this.material.depthTest = options.writeDepth ?? false;
    const mesh = new Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  render(renderer: WebGLRenderer, target: WebGLRenderTarget | null, face?: number): void {
    renderer.setRenderTarget(target, face);
    renderer.render(this.scene, camera);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
