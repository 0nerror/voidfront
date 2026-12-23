import { Group, Mesh, Vector3 } from 'three';
import type { FactionDef, ShipDef } from '@/data/schemas';
import type { Disposable } from '../core/Disposer';
import { EnginePlumes } from '../effects/EnginePlumes';
import type { Hardpoint, ShipModel } from '../models/ShipModel';
import { ToonMaterial } from '../rendering/materials/ToonMaterial';
import { RenderLayer } from '../rendering/RenderLayers';
import type { SharedUniforms } from '../rendering/SharedUniforms';
import { TurretVisuals } from './TurretVisuals';

/**
 * A ship as the renderer sees it. Holds no gameplay state: the simulation moves `root` and
 * calls setEngines, nothing else. Geometry belongs to the ModelLibrary and is shared.
 */
export class ShipVisual implements Disposable {
  readonly root = new Group();
  readonly velocity = new Vector3();
  private readonly material: ToonMaterial;
  protected readonly plumes: EnginePlumes;
  protected readonly turrets: TurretVisuals | null;
  private readonly hull: Mesh;

  constructor(
    shared: SharedUniforms,
    readonly def: ShipDef,
    readonly model: ShipModel,
    faction: FactionDef,
    options: { objectId: number; castShadow?: boolean },
  ) {
    const capital = def.render.inkClass === 'capital';
    this.material = new ToonMaterial(shared, {
      livery: faction.livery,
      inkClass: def.render.inkClass,
      panelScale: def.render.panelScale,
      panelLine: def.render.panelLine,
      objectId: options.objectId,
      shadowCascade: capital ? 1 : 0,
      toneAmount: capital ? 0.8 : 1,
    });
    const hull = (this.hull = new Mesh(model.geometry, this.material));
    if (options.castShadow ?? true) hull.layers.enable(capital ? RenderLayer.CastFar : RenderLayer.CastNear);
    this.plumes = new EnginePlumes(shared, model.nozzles, def.engine, faction.engine);
    this.root.add(hull, this.plumes.group);
    const emplacements = this.hardpoints('turret');
    this.turrets = emplacements.length > 0 ? new TurretVisuals(faction.id, this.material, emplacements) : null;
    if (this.turrets) this.root.add(...this.turrets.meshes);
  }

  setFaction(faction: FactionDef): void {
    this.material.setLivery(faction.livery);
    this.plumes.setPalette(faction.engine);
  }

  /** Hide the exterior while the camera sits inside it. */
  set exteriorVisible(v: boolean) {
    this.hull.visible = v;
    this.plumes.group.visible = v;
    if (this.turrets) this.turrets.visible = v;
  }

  setEngines(throttle: number, boost: number): void {
    this.plumes.set(throttle, boost);
    this.material.setGlow(0.55 + throttle * 0.45 + boost * 0.7);
  }

  hardpoints(kind: Hardpoint['kind']): Hardpoint[] {
    return this.model.hardpoints.filter((h) => h.kind === kind);
  }

  /** World-space muzzle position and aim for a hardpoint. */
  muzzle(h: Hardpoint, position: Vector3, direction: Vector3): void {
    this.root.updateMatrixWorld();
    position.copy(h.position).applyMatrix4(this.root.matrixWorld);
    direction.copy(h.direction).transformDirection(this.root.matrixWorld);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.material.dispose();
    this.plumes.dispose();
    this.turrets?.dispose();
  }
}
