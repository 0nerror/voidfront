import { Group, InstancedMesh, Matrix4, Vector3 } from 'three';
import type { EnvironmentDef, Livery } from '@/data/schemas';
import { Disposer, type Disposable } from '../core/Disposer';
import { ToonMaterial } from '../rendering/materials/ToonMaterial';
import type { SharedUniforms } from '../rendering/SharedUniforms';
import type { Rock, RockField } from '../world/RockField';

export function rockLivery(rock: EnvironmentDef['asteroids']['rock']): Livery {
  const stone = { base: rock.base, spec: 0.05, reflect: 0, emissive: 0 };
  const glow = { base: rock.vein, spec: 0, reflect: 0, emissive: 2.4 };
  return {
    shadowTint: rock.shadowTint,
    lightTint: rock.lightTint,
    slots: { primary: stone, secondary: stone, accent: stone, trim: stone, metal: stone, glass: stone, glow, marking: stone },
  };
}

/** Draws a RockField. Holds no positions of its own. */
export class AsteroidField implements Disposable {
  readonly group = new Group();
  private readonly disposer = new Disposer();
  private readonly sets: Array<{ mesh: InstancedMesh; rocks: Rock[] }> = [];
  private readonly m = new Matrix4();
  private readonly s = new Vector3();

  constructor(shared: SharedUniforms, look: EnvironmentDef['asteroids']['rock'], field: RockField) {
    const material = this.disposer.add(
      new ToonMaterial(shared, { livery: rockLivery(look), inkClass: 'fighter', panelScale: 0.9, panelLine: 0.02, objectId: 8, toneAmount: 1 }),
    );
    field.rocks.forEach((rocks, i) => {
      if (rocks.length === 0) return;
      const mesh = this.disposer.add(new InstancedMesh(field.shapes[i]!, material, rocks.length));
      rocks.forEach((rock, k) => mesh.setMatrixAt(k, this.compose(rock)));
      mesh.computeBoundingSphere();
      this.group.add(mesh);
      this.sets.push({ mesh, rocks });
    });
  }

  /** Re-upload the rocks that moved. Once per rendered frame. */
  sync(): void {
    for (const { mesh, rocks } of this.sets) {
      let dirty = false;
      rocks.forEach((rock, i) => {
        if (!rock.awake) return;
        mesh.setMatrixAt(i, this.compose(rock));
        dirty = true;
      });
      if (dirty) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.disposer.dispose();
  }

  private compose(rock: Rock): Matrix4 {
    return this.m.compose(rock.position, rock.rotation, this.s.setScalar(rock.size));
  }
}
