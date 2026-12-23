import { Color, DoubleSide, Group, Mesh, RingGeometry, Vector3, type ShaderMaterial } from 'three';
import type { Disposable } from '../core/Disposer';
import { damp } from '../core/math';
import type { NavGate } from '../flight/NavCourse';
import { createEffectMaterial } from '../rendering/materials/effectMaterial';
import { RenderLayer } from '../rendering/RenderLayers';
import type { SharedUniforms } from '../rendering/SharedUniforms';
import { navGateFrag, navGateVert } from '../shaders';

export const GATE_NEXT = new Color('#ffb020');
const GATE_LATER = new Color('#4fc3ff');
/** How many gates ahead are drawn; more would clutter the view and spoil the route. */
const AHEAD = 3;

/** Holographic rings. The next is amber and moving, later ones are thin and blue. */
export class NavGateVisuals implements Disposable {
  readonly group = new Group();
  private readonly ring = new RingGeometry(0.8, 1.16, 96, 1);
  private readonly items: Array<Mesh<RingGeometry, ShaderMaterial>>;

  constructor(shared: SharedUniforms, gates: readonly NavGate[]) {
    this.items = gates.map((gate) => {
      const material = createEffectMaterial({
        name: 'NavGate',
        vertexShader: navGateVert,
        fragmentShader: navGateFrag,
        blend: 'over',
        side: DoubleSide,
        uniforms: { uColor: { value: new Color() }, uTime: shared.frame.uTime, uFocus: { value: 0 }, uFade: { value: 0 } },
      });
      const mesh = new Mesh(this.ring, material);
      mesh.position.copy(gate.position);
      mesh.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), gate.normal);
      mesh.scale.setScalar(gate.radius);
      mesh.layers.set(RenderLayer.Glow);
      this.group.add(mesh);
      return mesh;
    });
  }

  update(next: number, dt: number): void {
    this.items.forEach((mesh, i) => {
      const u = mesh.material.uniforms;
      const ahead = i - next;
      const shown = ahead >= 0 && ahead < AHEAD ? (ahead === 0 ? 1 : 0.62) : 0;
      u.uFade!.value = damp(u.uFade!.value as number, shown, 6, dt);
      u.uFocus!.value = damp(u.uFocus!.value as number, ahead === 0 ? 1 : 0, 6, dt);
      (u.uColor!.value as Color).lerpColors(GATE_LATER, GATE_NEXT, u.uFocus!.value as number);
      mesh.visible = (u.uFade!.value as number) > 0.01;
    });
  }

  dispose(): void {
    this.group.removeFromParent();
    this.ring.dispose();
    for (const mesh of this.items) mesh.material.dispose();
  }
}
