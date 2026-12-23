import { Quaternion, Ray, Vector3 } from 'three';
import type { BvhHit, BvhRayHit, TriangleBvh } from './TriangleBvh';

/** Pose objects are held by reference, so a tumbling rock collides where it is drawn. */
export interface CollisionBody {
  shape: TriangleBvh;
  position: Vector3;
  quaternion: Quaternion;
  scale: number;
  /** Set for ships. A dead one is no longer solid, and sight lines ignore live ones. */
  owner?: { readonly alive: boolean; readonly flight: { readonly velocity: Vector3 } };
}

export interface Contact {
  body: CollisionBody | null;
  point: Vector3;
  /** Unit vector from the surface toward the sphere centre. */
  normal: Vector3;
  depth: number;
}

export const createContact = (): Contact => ({ body: null, point: new Vector3(), normal: new Vector3(), depth: 0 });

export class CollisionWorld {
  readonly bodies: CollisionBody[] = [];
  private readonly local = new Vector3();
  private readonly inverse = new Quaternion();
  private readonly hit: BvhHit = { point: new Vector3(), distance: 0 };
  private readonly ray = new Ray();
  private readonly rayHit: BvhRayHit = { normal: new Vector3(), distance: 0 };

  add(body: CollisionBody): void {
    this.bodies.push(body);
  }

  /** Bodies whose bounding sphere touches the given one. */
  near(centre: Vector3, radius: number, out: CollisionBody[]): CollisionBody[] {
    out.length = 0;
    for (const body of this.bodies) {
      if (body.owner && !body.owner.alive) continue;
      const reach = radius + body.shape.radius * body.scale;
      if (body.position.distanceToSquared(centre) < reach * reach) out.push(body);
    }
    return out;
  }

  /** Deepest overlap between a sphere and the candidate bodies. */
  sphere(centre: Vector3, radius: number, candidates: readonly CollisionBody[], out: Contact): boolean {
    let deepest = 0;
    for (const body of candidates) {
      this.inverse.copy(body.quaternion).invert();
      this.local.copy(centre).sub(body.position).applyQuaternion(this.inverse).divideScalar(body.scale);
      if (!body.shape.closest(this.local, radius / body.scale, this.hit)) continue;
      const depth = radius - this.hit.distance * body.scale;
      if (depth <= deepest) continue;
      deepest = depth;
      out.body = body;
      out.depth = depth;
      out.point.copy(this.hit.point).multiplyScalar(body.scale).applyQuaternion(body.quaternion).add(body.position);
      out.normal.copy(centre).sub(out.point);
      if (out.normal.lengthSq() < 1e-10) out.normal.copy(centre).sub(body.position);
      out.normal.normalize();
    }
    return deepest > 0;
  }

  /**
   * Distance to the first rock or fixed structure along a unit direction, or Infinity. Writes the surface
   * normal into `normal` when there is a hit.
   */
  raycast(origin: Vector3, direction: Vector3, range: number, normal?: Vector3): number {
    let best = range;
    let found = false;
    for (const body of this.bodies) {
      if (body.owner) continue;
      const radius = body.shape.radius * body.scale;
      this.local.copy(body.position).sub(origin);
      const along = this.local.dot(direction);
      if (along < -radius || along > best + radius) continue;
      if (this.local.lengthSq() - along * along > radius * radius) continue;
      this.inverse.copy(body.quaternion).invert();
      this.ray.origin.copy(this.local).negate().applyQuaternion(this.inverse).divideScalar(body.scale);
      this.ray.direction.copy(direction).applyQuaternion(this.inverse);
      if (!body.shape.raycast(this.ray, best / body.scale, this.rayHit)) continue;
      best = this.rayHit.distance * body.scale;
      found = true;
      normal?.copy(this.rayHit.normal).applyQuaternion(body.quaternion);
    }
    return found ? best : Infinity;
  }
}
