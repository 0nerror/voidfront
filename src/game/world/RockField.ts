import { Quaternion, Vector3, type BufferGeometry, type Curve } from 'three';
import type { BeltDef } from '@/data/schemas';
import type { Disposable } from '../core/Disposer';
import { Random } from '../core/random';
import { buildAsteroid } from '../models/procedural/asteroid';
import type { CollisionWorld } from '../physics/CollisionWorld';
import { TriangleBvh } from '../physics/TriangleBvh';

export interface Rock {
  position: Vector3;
  rotation: Quaternion;
  size: number;
  axis: Vector3;
  spin: number;
  /** Set while the rock is close enough to tumble, so the renderer knows what to re-upload. */
  awake: boolean;
}

export interface KeepClear {
  path: Curve<Vector3>;
  radius: number;
  spheres?: Array<{ c: Vector3; r: number }>;
}

const VARIANTS = 5;
/** Only boulders this close tumble; the rest stay still and cost nothing. */
const TUMBLE_RANGE = 420;

/** Where every asteroid is. Owned by the simulation; the renderer only reads it. */
export class RockField implements Disposable {
  readonly shapes: BufferGeometry[] = [];
  /** Rocks grouped by the shape they use. */
  readonly rocks: Rock[][] = Array.from({ length: VARIANTS }, () => []);
  private readonly turn = new Quaternion();

  constructor(belts: readonly BeltDef[], keepClear: KeepClear) {
    const lane = keepClear.path.getSpacedPoints(400);
    for (let i = 0; i < VARIANTS; i++) this.shapes.push(buildAsteroid((belts[0]?.seed ?? 1) + i * 31));
    for (const belt of belts) this.scatter(belt, lane, keepClear);
  }

  get count(): number {
    return this.rocks.reduce((n, set) => n + set.length, 0);
  }

  addTo(world: CollisionWorld): void {
    this.shapes.forEach((geometry, i) => {
      const shape = new TriangleBvh(geometry);
      for (const r of this.rocks[i]!) world.add({ shape, position: r.position, quaternion: r.rotation, scale: r.size });
    });
  }

  update(dt: number, viewer: Vector3): void {
    for (const set of this.rocks) {
      for (const rock of set) {
        rock.awake = rock.position.distanceToSquared(viewer) < TUMBLE_RANGE ** 2;
        if (rock.awake) rock.rotation.premultiply(this.turn.setFromAxisAngle(rock.axis, rock.spin * dt));
      }
    }
  }

  dispose(): void {
    for (const shape of this.shapes) shape.dispose();
  }

  private scatter(belt: BeltDef, lane: readonly Vector3[], keepClear: KeepClear): void {
    const rng = new Random(belt.seed);
    const centre = new Vector3().fromArray(belt.center);
    let placed = 0;
    for (let tries = 0; placed < belt.count && tries < belt.count * 40; tries++) {
      const a = rng.range(0, Math.PI * 2);
      const r = Math.sqrt(rng.range(belt.inner ** 2, belt.outer ** 2));
      const position = new Vector3(Math.cos(a) * r, rng.range(-1, 1) * rng.next() * belt.thickness, Math.sin(a) * r).add(centre);
      const size = belt.minSize + (belt.maxSize - belt.minSize) * Math.pow(rng.next(), 3.4);
      if (lane.some((p) => p.distanceTo(position) < keepClear.radius + size * 1.35)) continue;
      if (keepClear.spheres?.some((k) => k.c.distanceTo(position) < k.r + size)) continue;
      const axis = new Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize();
      this.rocks[placed % VARIANTS]!.push({
        position,
        size,
        axis,
        rotation: new Quaternion().setFromAxisAngle(axis, rng.range(0, 6.28)),
        spin: rng.range(0.02, 0.22) / Math.sqrt(size),
        awake: false,
      });
      placed++;
    }
  }
}
