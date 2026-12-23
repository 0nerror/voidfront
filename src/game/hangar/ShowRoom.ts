import { Group, Mesh, Vector3 } from 'three';
import { factions } from '@/data/registry';
import type { ShipDef } from '@/data/schemas';
import { Disposer, type Disposable } from '../core/Disposer';
import { ShipVisual } from '../entities/ShipVisual';
import type { ShipModel } from '../models/ShipModel';
import type { OrbitShot } from '../rendering/camera/CameraRig';
import { ToonMaterial } from '../rendering/materials/ToonMaterial';
import type { SharedUniforms } from '../rendering/SharedUniforms';
import { buildBay } from './bayModel';

/** Longest ship that is shown standing in the bay. Larger ones are shown outside, in space. */
const BAY_LIMIT = 30;

/** One ship on display: fighters in the flight bay, everything larger against the stars. */
export class ShowRoom implements Disposable {
  readonly group = new Group();
  readonly focus = new Vector3();
  shot: OrbitShot = { kind: 'orbit', distance: 26, yaw: 2.6, pitch: 0.2, fov: 42, minDistance: 14, maxDistance: 40, drift: 0.08 };
  private readonly disposer = new Disposer();
  private readonly bay: Mesh;
  private readonly walls: ToonMaterial;
  private ship: ShipVisual | null = null;

  constructor(private readonly shared: SharedUniforms, faction: string) {
    this.walls = this.disposer.add(
      new ToonMaterial(shared, { livery: factions.get(faction).livery, inkClass: 'capital', panelScale: 3, panelLine: 0.05, objectId: 3, toneAmount: 0.7 }),
    );
    this.bay = new Mesh(this.disposer.add(buildBay()), this.walls);
    this.bay.frustumCulled = false;
    this.group.add(this.bay);
  }

  set host(faction: string) {
    this.walls.setLivery(factions.get(faction).livery);
  }

  show(def: ShipDef, model: ShipModel): void {
    this.ship?.dispose();
    const ship = (this.ship = new ShipVisual(this.shared, def, model, factions.get(def.faction), { objectId: 1 }));
    const inside = def.lengthMeters < BAY_LIMIT && def.weapons !== undefined;
    const { min, max } = model.bounds;
    this.bay.visible = inside;
    ship.root.position.set(0, inside ? 1.3 - min.y : 0, inside ? -(min.z + max.z) / 2 : 0);
    ship.setEngines(inside ? 0.12 : 0.6, 0);
    this.group.add(ship.root);
    this.focus.set(0, inside ? 1.3 + (max.y - min.y) * 0.4 : 0, 0);
    const reach = model.bounds.getSize(new Vector3()).length();
    const distance = inside ? Math.max(16, reach * 0.92) : reach * 0.88;
    this.shot = { kind: 'orbit', distance, yaw: 2.55, pitch: 0.24, fov: 42, minDistance: distance * 0.6, maxDistance: distance * 1.4, drift: 0.09 };
  }

  dispose(): void {
    this.group.removeFromParent();
    this.ship?.dispose();
    this.disposer.dispose();
  }
}
