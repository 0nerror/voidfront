import { Quaternion, Vector3 } from 'three';
import type { BvhHit, TriangleBvh } from './TriangleBvh';

/** Pose objects are held by reference, so a tumbling rock collides where it is drawn. */
export interface CollisionBody {
  shape: TriangleBvh;
  position: Vector3;
  quaternion: Quaternion;
  scale: number;
}

export interface Contact {
  point: Vector3;
  /** Unit vector from the surface toward the sphere centre. */
  normal: Vector3;
  depth: number;
}

export const createContact = (): Contact => ({ point: new Vector3(), normal: new Vector3(), depth: 0 });

export class CollisionWorld {
  readonly bodies: CollisionBody[] = [];
  private readonly local = new Vector3();
  private readonly inverse = new Quaternion();
  private readonly hit: BvhHit = { point: new Vector3(), distance: 0 };

  add(body: CollisionBody): void {
    this.bodies.push(body);
  }

  /** Bodies whose bounding sphere touches the given one. */
  near(centre: Vector3, radius: number, out: CollisionBody[]): CollisionBody[] {
    out.length = 0;
    for (const body of this.bodies) {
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
      out.depth = depth;
      out.point.copy(this.hit.point).multiplyScalar(body.scale).applyQuaternion(body.quaternion).add(body.position);
      out.normal.copy(centre).sub(out.point);
      if (out.normal.lengthSq() < 1e-10) out.normal.copy(centre).sub(body.position);
      out.normal.normalize();
    }
    return deepest > 0;
  }
}
