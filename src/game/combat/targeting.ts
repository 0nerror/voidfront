import { Vector3 } from 'three';
import type { Craft, Part } from './Craft';

const rel = new Vector3();
const relV = new Vector3();
const nose = new Vector3();

/**
 * Where to aim so a shot fired now meets the target, allowing for both ships' motion.
 * Shots inherit the shooter's velocity, so only relative velocity matters. `from` is the
 * muzzle, for guns far from the middle of a large ship.
 */
export function leadPoint(shooter: Craft, target: Craft, shotSpeed: number, out: Vector3, from: Vector3 = shooter.flight.position): Vector3 {
  sightPoint(shooter, target, out);
  rel.copy(out).sub(from);
  relV.copy(target.flight.velocity).sub(shooter.flight.velocity);
  const a = relV.lengthSq() - shotSpeed * shotSpeed;
  const b = 2 * rel.dot(relV);
  const c = rel.lengthSq();
  let t = 0;
  if (Math.abs(a) < 1e-6) t = b < 0 ? -c / b : 0;
  else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const root = Math.sqrt(disc);
      const t0 = (-b - root) / (2 * a);
      const t1 = (-b + root) / (2 * a);
      t = Math.min(t0 > 0 ? t0 : Infinity, t1 > 0 ? t1 : Infinity);
      if (!Number.isFinite(t)) t = 0;
    }
  }
  return out.addScaledVector(relV, t);
}

/** What a ship is aiming at: the chosen part of its target, or the middle of it. */
export function sightPoint(shooter: Craft, target: Craft, out: Vector3): Vector3 {
  return target.locate(shooter.target === target ? shooter.targetPart : null, out);
}

/** The next working part of a large ship, then the ship as a whole. */
export function nextPart(target: Craft, current: Part | null): Part | null {
  const parts = target.parts.filter((p) => p.hull > 0 && p.kind !== 'turret');
  return parts[(current ? parts.indexOf(current) : -1) + 1] ?? null;
}

/** Radians between a ship's nose and a world point. */
export function angleOff(craft: Craft, point: Vector3): number {
  rel.copy(point).sub(craft.flight.position);
  return rel.lengthSq() < 1e-6 ? 0 : craft.flight.getForward(nose).angleTo(rel);
}

/** The candidate nearest the crosshair, favouring closer ones slightly. */
export function pickAhead(craft: Craft, candidates: readonly Craft[]): Craft | null {
  let best: Craft | null = null;
  let score = Infinity;
  for (const other of candidates) {
    const s = angleOff(craft, other.flight.position) + other.flight.position.distanceTo(craft.flight.position) / 9000;
    if (s < score) {
      score = s;
      best = other;
    }
  }
  return best;
}

export function pickNext(current: Craft | null, candidates: readonly Craft[]): Craft | null {
  if (candidates.length === 0) return null;
  return candidates[((current ? candidates.indexOf(current) : -1) + 1) % candidates.length]!;
}
