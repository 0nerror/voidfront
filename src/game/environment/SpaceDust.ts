import { Color, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, Vector3, DoubleSide, type ShaderMaterial } from 'three';
import type { EnvironmentDef } from '@/data/schemas';
import type { Disposable } from '../core/Disposer';
import { Random } from '../core/random';
import { createEffectMaterial } from '../rendering/materials/effectMaterial';
import { RenderLayer } from '../rendering/RenderLayers';
import type { SharedUniforms } from '../rendering/SharedUniforms';
import { dustFrag, dustVert } from '../shaders';

/** Motes that wrap around the camera. In open space they are the only cue for speed. */
export class SpaceDust implements Disposable {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;

  constructor(shared: SharedUniforms, def: EnvironmentDef['dust']) {
    const rng = new Random(55);
    const seeds = new Float32Array(def.count * 4).map(() => rng.next());
    const plane = new PlaneGeometry(1, 1);
    const geometry = new InstancedBufferGeometry();
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.getAttribute('position'));
    geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4));
    geometry.instanceCount = def.count;
    this.mesh = new Mesh(
      geometry,
      createEffectMaterial({
        name: 'SpaceDust',
        vertexShader: dustVert,
        fragmentShader: dustFrag,
        blend: 'add',
        side: DoubleSide,
        uniforms: {
          uVelocity: { value: new Vector3() },
          uRadius: { value: def.radius },
          uStreak: { value: 0.028 },
          uResolution: shared.frame.uResolution,
          uPixelScale: shared.frame.uPixelScale,
          uColor: { value: new Color('#cfe0ff') },
        },
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(RenderLayer.Glow);
  }

  setVelocity(v: Vector3, boost: number): void {
    const u = this.mesh.material.uniforms;
    (u.uVelocity!.value as Vector3).copy(v);
    u.uStreak!.value = 0.026 + boost * 0.05;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
