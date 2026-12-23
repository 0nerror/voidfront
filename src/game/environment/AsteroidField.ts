import { Group, InstancedMesh, Matrix4, Quaternion, Vector3, type CatmullRomCurve3 } from 'three';
import type { EnvironmentDef, Livery } from '@/data/schemas';
import { Disposer, type Disposable } from '../core/Disposer';
import { Random } from '../core/random';
import { buildAsteroid } from '../models/procedural/asteroid';
import { ToonMaterial } from '../rendering/materials/ToonMaterial';
import type { SharedUniforms } from '../rendering/SharedUniforms';

export function rockLivery(rock: EnvironmentDef['asteroids']['rock']): Livery {
  const stone = { base: rock.base, spec: 0.05, reflect: 0, emissive: 0 };
  const glow = { base: rock.vein, spec: 0, reflect: 0, emissive: 2.4 };
  return {
    shadowTint: rock.shadowTint,
    lightTint: rock.lightTint,
    slots: { primary: stone, secondary: stone, accent: stone, trim: stone, metal: stone, glass: stone, glow, marking: stone },
  };
}

interface Rock {
  position: Vector3;
  size: number;
  rotation: Quaternion;
  axis: Vector3;
  spin: number;
}

const VARIANTS = 5;
/** Only boulders this close tumble; the rest are static so their matrices never re-upload. */
const TUMBLE_RANGE = 420;

export class AsteroidField implements Disposable {
  readonly group = new Group();
  private readonly disposer = new Disposer();
  private readonly sets: Array<{ mesh: InstancedMesh; rocks: Rock[] }> = [];
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly s = new Vector3();

  /** `keepClear` lists curves and spheres the field must not block. */
  constructor(
    shared: SharedUniforms,
    def: EnvironmentDef['asteroids'],
    keepClear: { path: CatmullRomCurve3; radius: number; spheres: Array<{ c: Vector3; r: number }> },
  ) {
    const rng = new Random(def.seed);
    const lane = keepClear.path.getSpacedPoints(160);
    const material = this.disposer.add(
      new ToonMaterial(shared, { livery: rockLivery(def.rock), inkClass: 'fighter', panelScale: 0.9, panelLine: 0.02, objectId: 8, toneAmount: 1 }),
    );
    const buckets: Rock[][] = Array.from({ length: VARIANTS }, () => []);
    let placed = 0;
    for (let tries = 0; placed < def.count && tries < def.count * 40; tries++) {
      const a = rng.range(0, Math.PI * 2);
      const r = Math.sqrt(rng.range(def.inner ** 2, def.outer ** 2));
      const position = new Vector3(Math.cos(a) * r, rng.range(-1, 1) * rng.next() * def.thickness, Math.sin(a) * r);
      const size = def.minSize + (def.maxSize - def.minSize) * Math.pow(rng.next(), 3.4);
      if (lane.some((p) => p.distanceTo(position) < keepClear.radius + size * 2.6)) continue;
      if (keepClear.spheres.some((k) => k.c.distanceTo(position) < k.r + size)) continue;
      const axis = new Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize();
      buckets[placed % VARIANTS]!.push({
        position,
        size,
        axis,
        rotation: new Quaternion().setFromAxisAngle(axis, rng.range(0, 6.28)),
        spin: rng.range(0.02, 0.22) / Math.sqrt(size),
      });
      placed++;
    }
    buckets.forEach((rocks, i) => {
      if (rocks.length === 0) return;
      const mesh = new InstancedMesh(this.disposer.add(buildAsteroid(def.seed + i * 31)), material, rocks.length);
      this.disposer.add(mesh);
      rocks.forEach((rock, k) => mesh.setMatrixAt(k, this.compose(rock)));
      mesh.computeBoundingSphere();
      this.group.add(mesh);
      this.sets.push({ mesh, rocks });
    });
  }

  update(dt: number, viewer: Vector3): void {
    for (const { mesh, rocks } of this.sets) {
      let dirty = false;
      rocks.forEach((rock, i) => {
        if (rock.position.distanceToSquared(viewer) > TUMBLE_RANGE ** 2) return;
        rock.rotation.premultiply(this.q.setFromAxisAngle(rock.axis, rock.spin * dt));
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
