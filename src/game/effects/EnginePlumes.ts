import {
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  type IUniform,
} from 'three';
import type { EnginePalette } from '@/data/schemas';
import { Disposer, type Disposable } from '../core/Disposer';
import type { EngineNozzle } from '../models/ShipModel';
import { createEffectMaterial } from '../rendering/materials/effectMaterial';
import { RenderLayer } from '../rendering/RenderLayers';
import type { SharedUniforms } from '../rendering/SharedUniforms';
import { flareFrag, flareVert, plumeFrag, plumeVert } from '../shaders';

const SHELLS = 3; // sheath, core, heat haze

/** All exhaust for one ship: two draw calls regardless of engine count. */
export class EnginePlumes implements Disposable {
  readonly group = new Group();
  private readonly disposer = new Disposer();
  private readonly throttleU: IUniform<number> = { value: 0.7 };
  private readonly boostU: IUniform<number> = { value: 0 };
  private readonly swellU: IUniform<number> = { value: 1 };
  private readonly lengthU: IUniform<number>;
  private readonly radiusU: IUniform<number>;
  private readonly colors = {
    uCoreColor: { value: new Color() },
    uMidColor: { value: new Color() },
    uOuterColor: { value: new Color() },
    uBoostColor: { value: new Color() },
  };

  constructor(shared: SharedUniforms, nozzles: EngineNozzle[], private readonly size: { plumeLength: number; plumeRadius: number }, palette: EnginePalette) {
    this.setPalette(palette);
    this.lengthU = { value: size.plumeLength };
    this.radiusU = { value: size.plumeRadius };
    const uniforms = {
      ...this.colors,
      uThrottle: this.throttleU,
      uBoost: this.boostU,
      uTime: shared.frame.uTime,
      uSwell: this.swellU,
    };

    const tube = this.disposer.add(new CylinderGeometry(1, 1, 1, 28, 20, true));
    tube.rotateX(Math.PI / 2).translate(0, 0, 0.5);
    const count = nozzles.length * SHELLS;
    const shells = new Float32Array(count);
    const plume = this.disposer.add(
      createEffectMaterial({
        name: 'EnginePlume',
        vertexShader: plumeVert,
        fragmentShader: plumeFrag,
        blend: 'add',
        side: DoubleSide,
        uniforms: { ...uniforms, uLength: this.lengthU, uRadius: this.radiusU },
      }),
    );
    const mesh = new InstancedMesh(tube, plume, count);
    const m = new Matrix4();
    nozzles.forEach((n, i) => {
      for (let s = 0; s < SHELLS; s++) {
        shells[i * SHELLS + s] = s;
        mesh.setMatrixAt(i * SHELLS + s, m.makeScale(n.scale, n.scale, n.scale).setPosition(n.position));
      }
    });
    tube.setAttribute('aShell', new InstancedBufferAttribute(shells, 1));
    mesh.frustumCulled = false;
    mesh.layers.set(RenderLayer.Glow);
    this.disposer.add(mesh);

    const plane = new PlaneGeometry(1, 1);
    const flare = this.disposer.add(new InstancedBufferGeometry());
    flare.index = plane.index;
    flare.setAttribute('position', plane.getAttribute('position'));
    flare.setAttribute(
      'aFlare',
      new InstancedBufferAttribute(
        new Float32Array(nozzles.flatMap((n) => [n.position.x, n.position.y, n.position.z, size.plumeRadius * n.scale * 2.7])),
        4,
      ),
    );
    flare.instanceCount = nozzles.length;
    const flareMaterial = this.disposer.add(
      createEffectMaterial({ name: 'EngineFlare', vertexShader: flareVert, fragmentShader: flareFrag, blend: 'add', uniforms }),
    );
    const flareMesh = new Mesh(flare, flareMaterial);
    flareMesh.frustumCulled = false;
    flareMesh.layers.set(RenderLayer.Glow);
    this.group.add(mesh, flareMesh);
  }

  setPalette(p: EnginePalette): void {
    this.colors.uCoreColor.value.set(p.core);
    this.colors.uMidColor.value.set(p.mid);
    this.colors.uOuterColor.value.set(p.outer);
    this.colors.uBoostColor.value.set(p.boost);
  }

  set(throttle: number, boost: number): void {
    this.throttleU.value = throttle;
    this.boostU.value = boost;
  }

  /** Enlarge the flames, so a ship too far away to make out still reads as a streak of light. */
  set swell(k: number) {
    this.swellU.value = k;
    this.lengthU.value = this.size.plumeLength * k;
    this.radiusU.value = this.size.plumeRadius * k;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.disposer.dispose();
  }
}
