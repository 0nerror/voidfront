import { Quaternion, Vector3 } from 'three';
import type { Craft } from '../combat/Craft';
import { clamp } from '../core/math';
import type { FlightControls, FlightModel } from '../physics/FlightModel';
import type { CollisionBody, CollisionWorld } from '../physics/CollisionWorld';

const local = new Vector3();
const inverse = new Quaternion();
const side = new Vector3();

/**
 * Put the nose on a world direction with stick inputs alone. Returns the angle still to go.
 * `level` settles the wings when nearly on target; dogfighters leave it off and stay banked.
 */
export function steerNose(flight: FlightModel, direction: Vector3, out: FlightControls, gain = 3.4, level = true): number {
  local.copy(direction).applyQuaternion(inverse.copy(flight.quaternion).invert()).normalize();
  const { x, y, z } = local;
  const up = Math.atan2(y, Math.hypot(x, z));
  const right = Math.atan2(x, -z);
  const off = Math.acos(clamp(-z, -1, 1));
  const w = flight.angularVelocity;
  out.pitch = clamp(up * gain - w.x * 0.42, -1, 1);
  out.yaw = clamp(right * gain + w.y * 0.42, -1, 1);
  // Bank so the stronger pitch axis does the work on big corrections
  if (off > 0.5) out.roll = clamp(Math.atan2(x, Math.max(y, 0.05)) * 0.9, -1, 1);
  else out.roll = level ? clamp(side.set(1, 0, 0).applyQuaternion(flight.quaternion).y * 1.4, -0.6, 0.6) : 0;
  return off;
}

const nearby: CollisionBody[] = [];
const probe = new Vector3();
const rel = new Vector3();
const away = new Vector3();
const bend = new Vector3();
const centre = new Vector3();

/** Add one obstacle's push to `bend`. Returns its urgency. */
function skirt(flight: FlightModel, position: Vector3, radius: number, look: number): number {
  rel.copy(position).sub(flight.position);
  const along = rel.dot(probe);
  if (along < -radius * 0.3) return 0;
  away.copy(probe).multiplyScalar(clamp(along, 0, look)).sub(rel);
  const miss = away.length();
  const room = radius + 13;
  if (miss > room) return 0;
  const gap = Math.max(0, rel.length() - radius);
  const urgency = clamp(1.15 - gap / look, 0, 1) * clamp((room - miss) / 16, 0.15, 1);
  if (miss < 0.5) away.set(0.3, 1, 0.1).cross(probe); // dead centre: any side will do
  bend.addScaledVector(away.normalize(), urgency);
  return urgency;
}

/**
 * Bend `direction` (unit) around rocks in the ship's path. Returns 0..1 urgency; above about
 * 0.6 the pilot should be thinking about nothing else.
 */
export function avoidObstacles(flight: FlightModel, world: CollisionWorld, direction: Vector3): number {
  const speed = flight.speed;
  const look = 45 + speed * 1.9;
  probe.copy(flight.velocity).multiplyScalar(speed > 1 ? 1 / speed : 0).lerp(direction, 0.45).normalize();
  world.near(flight.position, look, nearby);
  let worst = 0;
  bend.set(0, 0, 0);
  for (const body of nearby) {
    const ship = body.owner as Craft | undefined;
    if (!ship) worst = Math.max(worst, skirt(flight, body.position, body.shape.radius * body.scale, look));
    else if (ship.flight !== flight) for (const s of ship.spheres) worst = Math.max(worst, skirt(flight, ship.locate(s, centre), s.radius, look));
  }
  if (worst > 0) {
    if (bend.lengthSq() > 1) bend.normalize();
    direction.addScaledVector(bend, 0.4 + worst * 1.7).normalize();
  }
  return worst;
}
