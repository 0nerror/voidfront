import { Quaternion, Vector3 } from 'three';
import { ships } from '@/data/registry';
import type { DifficultyDef, SectorDef, ShipDef } from '@/data/schemas';
import type { MissionDef } from '@/data/story';
import { Craft, type PilotControls } from '../combat/Craft';
import { Encounter } from '../combat/Encounter';
import type { SimEvent } from '../combat/events';
import { Ordnance } from '../combat/Ordnance';
import { nextPart, pickAhead, pickNext } from '../combat/targeting';
import { Random } from '../core/random';
import { courseLine, layoutGates, NavCourse, type NavGate } from '../flight/NavCourse';
import { Mission, type WingOrder } from '../mission/Mission';
import type { Roster } from '../mission/Units';
import type { ShipModel } from '../models/ShipModel';
import { CollisionWorld } from '../physics/CollisionWorld';

const RESPAWN_SECONDS = 2.4;
const START_SPEED = 40;
/** A jammer covers friends this close, metres. */
const JAM_RANGE = 900;
/** Radar sees large ships this many times further than fighters. */
const LARGE_ECHO = 4;

export interface Assignment {
  mission: MissionDef;
  roster: Roster;
}

/**
 * Everything that happens in one sector, with no renderer: ships, weapons, enemies, course.
 * Whole races and dogfights run in unit tests, which is how handling and AI stay honest.
 */
export class SectorSim {
  readonly world = new CollisionWorld();
  readonly ordnance = new Ordnance();
  readonly player: Craft;
  readonly crafts: Craft[] = [];
  readonly gates: NavGate[];
  readonly course: NavCourse | null;
  readonly encounter: Encounter | null;
  mission: Mission | null = null;
  readonly spawn = { position: new Vector3(), quaternion: new Quaternion() };
  time = 0;
  private respawnIn = 0;
  private events: SimEvent[] = [];
  private readonly rng = new Random(5150);
  private readonly gap = new Vector3();
  private readonly friends: Craft[];
  private readonly enlisted = new Map<string, Craft>();
  private sweep = 0;
  private gunnery = { friendly: 1, hostile: 1 };

  constructor(
    ship: ShipDef,
    readonly sector: SectorDef,
    private readonly modelOf: (ship: ShipDef) => ShipModel,
    difficulty: DifficultyDef,
    readonly assignment: Assignment | null = null,
  ) {
    this.player = this.enlist(ship, 'friendly');
    this.friends = [this.player];
    this.gates = assignment ? [] : layoutGates(sector);
    this.course = sector.course && !assignment
      ? new NavCourse(this.gates, sector.course.medals, {
          onGate: (index, time) => this.events.push({ type: 'gate', index, time }),
          onFinish: (time, medal, record) => this.events.push({ type: 'finish', time, medal, record }),
        })
      : null;
    const start = assignment ? { position: assignment.mission.start.at, yawDeg: assignment.mission.start.yawDeg } : sector.spawn;
    this.spawn.position.fromArray(start.position);
    this.spawn.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), (start.yawDeg * Math.PI) / 180);
    this.encounter = sector.encounter && !assignment
      ? new Encounter(sector.encounter, this.player, (id) => this.enlist(ships.get(id), 'hostile'), difficulty, this.rng)
      : null;
    this.restart(difficulty);
  }

  /** The line the course follows, or a short run ahead of the start. Asteroid belts keep clear of it. */
  line(): ReturnType<typeof courseLine> {
    const ahead = this.player.flight.getForward(new Vector3()).multiplyScalar(260).add(this.spawn.position);
    return courseLine(this.gates.length > 0 ? this.gates.map((g) => g.position) : [ahead], this.spawn.position);
  }

  /** Back to the start with a fresh ship, a cleared clock and the enemy yet to come. */
  restart(difficulty: DifficultyDef): void {
    this.course?.reset();
    this.encounter?.restart(difficulty);
    this.ordnance.clear();
    this.events = [];
    this.player.place(this.spawn.position, this.spawn.quaternion, START_SPEED);
    this.player.harm = difficulty.harm;
    this.gunnery = { friendly: 1.1, hostile: 0.7 + difficulty.aimErrorDeg };
    if (!this.assignment) return;
    const { mission, roster } = this.assignment;
    const recruit = (key: string, ship: string, team: Craft['team']): Craft => {
      let craft = this.enlisted.get(key);
      if (!craft) this.enlisted.set(key, (craft = this.enlist(ships.get(ship), team)));
      return craft;
    };
    this.mission = new Mission(mission, this.player, recruit, difficulty, this.rng, this.sector.boundary, roster);
  }

  get outOfBounds(): boolean {
    return this.player.flight.position.length() > this.sector.boundary;
  }

  get hostiles(): Craft[] {
    return this.crafts.filter((c) => c.alive && c.team === 'hostile');
  }

  /** Whether the player's radar can make a ship out. */
  detects(craft: Craft): boolean {
    const { flight, def } = this.player;
    const range = def.radar * craft.def.signature * (craft.large ? LARGE_ECHO : 1);
    return craft.flight.position.distanceToSquared(flight.position) < range * range;
  }

  targetAhead(): void {
    this.aimAt(pickAhead(this.player, this.contacts()));
  }

  targetNext(): void {
    this.aimAt(pickNext(this.player.target, this.contacts()));
  }

  /** Step through the systems of a large target. */
  targetPart(): void {
    const { target, targetPart } = this.player;
    if (target?.alive) this.player.targetPart = nextPart(target, targetPart);
  }

  command(order: WingOrder): void {
    this.mission?.command(order, this.events);
  }

  private contacts(): Craft[] {
    return this.hostiles.filter((h) => this.detects(h));
  }

  private aimAt(target: Craft | null): void {
    if (target !== this.player.target) this.player.targetPart = null;
    this.player.target = target;
  }

  /** Events since the last call, oldest first. */
  drain(): SimEvent[] {
    const list = this.events;
    this.events = [];
    return list;
  }

  step(controls: Readonly<PilotControls>, dt: number): void {
    const { player, crafts, world, events, course, encounter, mission } = this;
    this.time += dt;
    Object.assign(player.controls, controls);
    for (const c of crafts) c.remember();
    if (!player.target?.alive) this.targetAhead();
    if (player.targetPart && player.targetPart.hull <= 0) player.targetPart = null;
    encounter?.think(dt, this.friends, world, this.sector.boundary);
    mission?.think(dt, crafts, world);
    this.jam(dt);
    for (const c of crafts) {
      if (!c.alive) continue;
      c.step(dt, world, events);
      if (c.alive) c.arms.step(dt, c, world, this.ordnance, events);
    }
    this.fireTurrets(dt);
    this.ram();
    this.ordnance.step(dt, crafts, world, events);
    encounter?.update(dt, world, events);
    mission?.update(dt, world, events);

    if (player.alive) {
      course?.update(player.previous.position, player.flight.position, dt);
      if (player.flight.position.length() > this.sector.boundary * 1.5) this.recall();
    } else if (!encounter && !mission) {
      if (course?.state === 'running') course.elapsed += dt; // the clock does not wait
      if (events.some((e) => e.type === 'destroyed' && e.craft === player)) this.respawnIn = RESPAWN_SECONDS;
      this.respawnIn -= dt;
      if (this.respawnIn <= 0) this.respawn();
    }
  }

  private enlist(def: ShipDef, team: Craft['team']): Craft {
    const craft = new Craft(this.crafts.length, def, team, this.modelOf(def));
    this.crafts.push(craft);
    if (craft.body) this.world.add(craft.body);
    return craft;
  }

  private fireTurrets(dt: number): void {
    const armed = this.crafts.filter((c) => c.alive && c.turrets.length > 0);
    if (armed.length === 0) return;
    for (const team of ['friendly', 'hostile'] as const) {
      const foes = this.crafts.filter((c) => c.alive && c.team === (team === 'friendly' ? 'hostile' : 'friendly'));
      for (const ship of armed) {
        if (ship.team !== team) continue;
        for (const t of ship.turrets) t.step(dt, foes, this.world, this.ordnance, this.gunnery[team], this.events);
      }
    }
  }

  /** Work out who is covered by whose jamming. */
  private jam(dt: number): void {
    this.sweep -= dt;
    if (this.sweep > 0) return;
    this.sweep = 0.4;
    const jammers = this.crafts.filter((c) => c.alive && c.def.jamming > 0 && c.disrupted <= 0);
    for (const c of this.crafts) {
      c.cover = 0;
      for (const j of jammers) {
        if (j.team !== c.team || j.flight.position.distanceTo(c.flight.position) > JAM_RANGE) continue;
        c.cover = Math.max(c.cover, j === c ? j.def.jamming : j.def.jamming * 0.7);
      }
    }
  }

  /** Small ships are solid to each other. Large ones collide by their exact hulls instead. */
  private ram(): void {
    const { crafts } = this;
    for (let i = 0; i < crafts.length; i++) {
      for (let k = i + 1; k < crafts.length; k++) {
        const [a, b] = [crafts[i]!, crafts[k]!];
        if (!a.alive || !b.alive || a.large || b.large) continue;
        const reach = (a.reach + b.reach) * 0.55;
        this.gap.copy(a.flight.position).sub(b.flight.position);
        const distance = this.gap.length();
        if (distance > reach || distance < 1e-3) continue;
        const normal = this.gap.divideScalar(distance);
        const closing = -a.flight.velocity.clone().sub(b.flight.velocity).dot(normal);
        a.flight.position.addScaledVector(normal, (reach - distance) / 2);
        b.flight.position.addScaledVector(normal, (distance - reach) / 2);
        const point = b.flight.position.clone().lerp(a.flight.position, 0.5);
        const back = normal.clone().negate();
        a.strike(point, normal.clone(), closing / 2, this.events);
        b.strike(point, back, closing / 2, this.events);
      }
    }
  }

  /** Too far out. A racer starts again; in a fight the ship is turned round where it is. */
  private recall(): void {
    const { player } = this;
    if (this.encounter || this.mission) {
      const inward = player.flight.position.clone().negate().normalize();
      const edge = inward.clone().multiplyScalar(-this.sector.boundary * 0.95);
      const { hull, shield } = player;
      player.flight.reset(edge, lookRotation(inward), player.flight.def.maxSpeed * 0.6);
      player.remember();
      Object.assign(player, { hull, shield });
    } else {
      this.course?.reset();
      player.place(this.spawn.position, this.spawn.quaternion, START_SPEED);
    }
    this.events.push({ type: 'recalled' });
  }

  /** Mid-run, return to the last gate facing the next one; otherwise to the start. */
  private respawn(): void {
    const { course, player } = this;
    if (course?.state === 'running' && course.next > 0) {
      const last = this.gates[course.next - 1]!;
      const ahead = this.gates[course.next]!.position.clone().sub(last.position).normalize();
      player.place(last.position.clone().addScaledVector(ahead, 4), lookRotation(ahead), 60);
    } else {
      player.place(this.spawn.position, this.spawn.quaternion, START_SPEED);
    }
    this.events.push({ type: 'respawned' });
  }
}

/** Rotation that points -Z along `direction` with the least roll. */
export function lookRotation(direction: Vector3): Quaternion {
  const yaw = Math.atan2(-direction.x, -direction.z);
  const pitch = Math.asin(Math.max(-1, Math.min(1, direction.y)));
  return new Quaternion()
    .setFromAxisAngle(new Vector3(0, 1, 0), yaw)
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch));
}
