import { CatmullRomCurve3, Euler, Quaternion, Vector3 } from 'three';
import type { SectorDef } from '@/data/schemas';

export interface NavGate {
  position: Vector3;
  normal: Vector3;
  radius: number;
}

export type Medal = 'gold' | 'silver' | 'bronze';
export type CourseState = 'waiting' | 'running' | 'finished';

export interface CourseEvents {
  onGate(index: number, elapsed: number): void;
  onFinish(elapsed: number, medal: Medal | null, record: boolean): void;
}

/** Place a sector's gates in world space, facing along the line that joins them. */
export function layoutGates(sector: SectorDef): NavGate[] {
  const gates = sector.course?.gates ?? [];
  const positions = gates.map((g) => {
    const p = new Vector3().fromArray(g.position);
    if (!g.anchor) return p;
    const ship = sector.ships.find((s) => s.id === g.anchor)!;
    return p.applyQuaternion(poseOf(ship.rotationDeg)).add(new Vector3().fromArray(ship.position));
  });
  return positions.map((position, i) => {
    const before = positions[Math.max(0, i - 1)]!;
    const after = positions[Math.min(positions.length - 1, i + 1)]!;
    const into = position.clone().sub(before).normalize();
    const out = after.clone().sub(position).normalize();
    return { position, normal: into.add(out).normalize(), radius: gates[i]!.radius };
  });
}

export function poseOf(rotationDeg: readonly [number, number, number]): Quaternion {
  const [x, y, z] = rotationDeg.map((d) => (d * Math.PI) / 180) as [number, number, number];
  return new Quaternion().setFromEuler(new Euler(x, y, z));
}

export const courseLine = (points: readonly Vector3[], spawn: Vector3): CatmullRomCurve3 =>
  new CatmullRomCurve3([spawn.clone(), ...points], false, 'centripetal');

/**
 * Timed run. There is no mode to enter: crossing gate one starts the clock, whenever the
 * pilot feels like it, and crossing it again after a finish starts another.
 */
export class NavCourse {
  state: CourseState = 'waiting';
  next = 0;
  elapsed = 0;
  /** Seconds at each gate this run and on the best run. */
  splits: number[] = [];
  best: number[] | null = null;
  /** Seconds behind (+) or ahead (-) of the best run at the last gate, once there is one to race. */
  delta: number | null = null;
  private readonly rel = new Vector3();
  private readonly hit = new Vector3();

  constructor(
    readonly gates: NavGate[],
    private readonly medals: NonNullable<SectorDef['course']>['medals'],
    private readonly events: CourseEvents,
  ) {}

  get bestTime(): number | null {
    return this.best?.at(-1) ?? null;
  }

  medalFor(time: number): Medal | null {
    if (time <= this.medals.gold) return 'gold';
    if (time <= this.medals.silver) return 'silver';
    return time <= this.medals.bronze ? 'bronze' : null;
  }

  reset(): void {
    this.state = 'waiting';
    this.next = 0;
    this.elapsed = 0;
    this.splits = [];
    this.delta = null;
  }

  update(from: Vector3, to: Vector3, dt: number): void {
    if (this.state === 'running') this.elapsed += dt;
    const gate = this.gates[this.next]!;
    const t = this.crossing(gate, from, to);
    if (t === null) return;
    if (this.next === 0) {
      this.state = 'running';
      this.splits = [];
      this.elapsed = (1 - t) * dt;
    }
    const time = this.next === 0 ? 0 : this.elapsed - (1 - t) * dt; // sub-step accuracy
    this.splits.push(time);
    const rival = this.best?.[this.next];
    this.delta = this.next === 0 || rival === undefined ? null : time - rival;
    const index = this.next;
    this.next = (this.next + 1) % this.gates.length;
    this.events.onGate(index, time);
    if (index < this.gates.length - 1) return;
    this.state = 'finished';
    this.elapsed = time;
    const record = this.bestTime === null || time < this.bestTime;
    if (record) this.best = [...this.splits];
    this.events.onFinish(time, this.medalFor(time), record);
  }

  private crossing(gate: NavGate, from: Vector3, to: Vector3): number | null {
    const a = this.rel.copy(from).sub(gate.position).dot(gate.normal);
    const b = this.rel.copy(to).sub(gate.position).dot(gate.normal);
    if (a * b > 0 || a === b) return null;
    const t = a / (a - b);
    return this.hit.lerpVectors(from, to, t).distanceTo(gate.position) <= gate.radius ? t : null;
  }
}
