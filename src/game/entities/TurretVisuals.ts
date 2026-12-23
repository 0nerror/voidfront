import { InstancedMesh, Matrix4, Quaternion, Vector3, type Object3D } from 'three';
import type { Turret } from '../combat/Turret';
import type { Hardpoint } from '../models/ShipModel';
import { PIVOT, turretModel } from '../models/turretModel';
import type { ToonMaterial } from '../rendering/materials/ToonMaterial';
import { RenderLayer } from '../rendering/RenderLayers';

const Y = new Vector3(0, 1, 0);

/** Every turret on one large ship, in two draw calls. Follows the simulated turrets if given them. */
export class TurretVisuals {
  readonly meshes: Object3D[];
  private readonly gun: InstancedMesh;
  private readonly mount: InstancedMesh;
  private readonly m = new Matrix4();
  private readonly basis = new Matrix4();
  private readonly q = new Quaternion();
  private readonly p = new Vector3();
  private readonly s = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly back = new Vector3();

  constructor(faction: string, material: ToonMaterial, private readonly points: readonly Hardpoint[]) {
    const model = turretModel(faction);
    this.mount = new InstancedMesh(model.mount, material, points.length);
    this.gun = new InstancedMesh(model.gun, material, points.length);
    points.forEach((h, i) => {
      this.mount.setMatrixAt(i, this.m.compose(h.position, this.q.setFromUnitVectors(Y, h.up ?? Y), this.s.setScalar(h.size ?? 1)));
      this.pose(i, h.direction, 1);
    });
    this.meshes = [this.mount, this.gun];
    for (const mesh of [this.mount, this.gun]) {
      mesh.layers.enable(RenderLayer.CastFar);
      mesh.frustumCulled = false; // bounds would have to follow the barrels
    }
  }

  set visible(v: boolean) {
    this.mount.visible = this.gun.visible = v;
  }

  follow(turrets: readonly Turret[]): void {
    turrets.forEach((t) => {
      const i = this.points.indexOf(t.point);
      if (i < 0) return;
      if (t.working) this.pose(i, t.aim, 1);
      else this.pose(i, this.back.copy(t.point.up ?? Y).multiplyScalar(-0.5).add(t.point.direction).normalize(), 0.72);
    });
    this.gun.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mount.dispose();
    this.gun.dispose();
  }

  private pose(i: number, aim: Vector3, scale: number): void {
    const h = this.points[i]!;
    const deck = h.up ?? Y;
    const back = this.back.copy(aim).negate();
    this.right.crossVectors(deck, back);
    if (this.right.lengthSq() < 1e-6) this.right.set(1, 0, 0);
    this.right.normalize();
    this.up.crossVectors(back, this.right);
    this.basis.makeBasis(this.right, this.up, back);
    const size = h.size ?? 1;
    this.p.copy(h.position).addScaledVector(deck, PIVOT * size);
    this.gun.setMatrixAt(i, this.m.compose(this.p, this.q.setFromRotationMatrix(this.basis), this.s.setScalar(size * scale)));
  }
}
