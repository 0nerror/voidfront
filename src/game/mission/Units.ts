import { Euler, Quaternion, Vector3 } from 'three';
import { characters, difficulties, doctrines, ships } from '@/data/registry';
import type { DifficultyDef } from '@/data/schemas';
import type { MissionDef, OrderDef, UnitDef } from '@/data/story';
import { Captain } from '../ai/Captain';
import { Squadron, type Orders } from '../ai/Squadron';
import type { Craft, Team } from '../combat/Craft';
import type { Random } from '../core/random';
import type { CollisionBody, CollisionWorld } from '../physics/CollisionWorld';

/** Friends fly the same whatever the difficulty, so that raising it does not also raise them. */
const FRIENDLY_SKILL = 'normal';
/** Used when a unit names no doctrine of its own. */
const HOUSE_DOCTRINE: Record<string, string> = { terran: 'terran-wing', veyr: 'veyr-line', sylari: 'sylari-dance', kharad: 'kharad-ambush', ancient: 'ancient-swarm' };

export interface Unit {
  def: UnitDef;
  crafts: Craft[];
  squadron: Squadron | null;
  captains: Captain[];
  state: 'waiting' | 'present' | 'gone';
  /** Ships that left alive. */
  departed: number;
}

/** Who may fly in the wing, and anyone unfit for it. Decided by the career before launch. */
export interface Roster {
  /** Characters who cannot fly this mission. A reserve pilot takes their place. */
  absent: ReadonlySet<string>;
}

/** Every ship in a mission: created dormant, brought in on cue, and given orders. */
export class Units {
  readonly all: Unit[];
  private readonly byId = new Map<string, Unit>();

  constructor(
    mission: MissionDef,
    private readonly player: Craft,
    enlist: (key: string, ship: string, team: Team) => Craft,
    difficulty: DifficultyDef,
    private readonly rng: Random,
    private readonly bounds: number,
    roster: Roster,
  ) {
    this.all = mission.units.map((def) => {
      const crafts = Array.from({ length: def.count }, (_, i) => {
        const craft = enlist(`${def.id}:${i}`, def.ship, def.team);
        const who = def.pilots[i];
        craft.pilot = who && !roster.absent.has(who) ? who : null;
        craft.name = who ? (craft.pilot ? characters.get(who).callsign : 'Reserve') : (def.name ?? ships.get(def.ship).name);
        craft.alive = false;
        return craft;
      });
      const fighters = crafts[0]!.arms.guns.length > 0 && !crafts[0]!.large;
      const doctrine = doctrines.get(def.doctrine ?? HOUSE_DOCTRINE[crafts[0]!.def.faction] ?? 'veyr-line');
      const unit: Unit = {
        def, crafts, state: 'waiting', departed: 0,
        squadron: fighters ? new Squadron(crafts, doctrine, def.team === 'friendly' ? difficulties.get(FRIENDLY_SKILL) : difficulty, rng) : null,
        captains: fighters ? [] : crafts.map((c) => new Captain(c)),
      };
      this.byId.set(def.id, unit);
      return unit;
    });
  }

  get(id: string): Unit {
    const unit = this.byId.get(id);
    if (!unit) throw new Error(`Mission has no unit "${id}"`);
    return unit;
  }

  /** The live ships of some units; `player` means the player. */
  ships(ids: readonly string[]): Craft[] {
    return ids.flatMap((id) => (id === 'player' ? [this.player] : this.get(id).crafts));
  }

  think(dt: number, crafts: readonly Craft[], world: CollisionWorld): void {
    const hostile = crafts.filter((c) => c.alive && c.team === 'hostile');
    const friendly = crafts.filter((c) => c.alive && c.team === 'friendly');
    for (const unit of this.all) {
      if (unit.state !== 'present') continue;
      const foes = unit.def.team === 'hostile' ? friendly : unit.def.team === 'friendly' ? hostile : [];
      unit.squadron?.think(dt, foes, world, this.bounds, this.player.flight.position);
      for (const captain of unit.captains) if (captain.craft.alive) captain.think(foes);
    }
  }

  /** Take ships that have reached the edge with leave to go out of play. Returns them. */
  dismiss(): Craft[] {
    const gone: Craft[] = [];
    for (const unit of this.all) {
      if (unit.state !== 'present') continue;
      const leaving = unit.squadron?.orders.kind === 'withdraw';
      for (const craft of unit.crafts) {
        const done = leaving ? craft.flight.position.length() > this.bounds * 0.92 : unit.captains.some((c) => c.craft === craft && c.finished);
        if (!craft.alive || !done) continue;
        craft.alive = false;
        unit.departed++;
        gone.push(craft);
      }
      if (unit.crafts.every((c) => !c.alive)) unit.state = 'gone';
    }
    return gone;
  }

  arrive(unit: Unit, world: CollisionWorld): Craft[] {
    const { def, crafts } = unit;
    unit.state = 'present';
    const centre = new Vector3();
    const facing = new Quaternion();
    if (Array.isArray(def.at)) {
      centre.fromArray(def.at);
      facing.setFromAxisAngle(new Vector3(0, 1, 0), (def.yawDeg * Math.PI) / 180);
    } else {
      const from = def.at.from === 'player' ? this.player : (this.get(def.at.from).crafts.find((c) => c.alive) ?? this.player);
      const [right, up] = def.at.bearingDeg.map((d) => (d * Math.PI) / 180) as [number, number];
      const ahead = from.flight.getForward(new Vector3());
      const bearing = new Vector3(0, 0, -1).applyEuler(new Euler(up, Math.atan2(-ahead.x, -ahead.z) - right, 0, 'YXZ'));
      centre.copy(from.flight.position).addScaledVector(bearing, def.at.distance);
      if (centre.length() > this.bounds * 0.9) centre.setLength(this.bounds * 0.9);
      const toward = from.flight.position.clone().sub(centre).normalize();
      facing.setFromEuler(new Euler(Math.asin(toward.y), Math.atan2(-toward.x, -toward.z), 0, 'YXZ'));
    }
    const formation = doctrines.get(def.doctrine ?? 'terran-wing').formation;
    crafts.forEach((craft, i) => {
      const slot = craft.large
        ? new Vector3(i * craft.reach * 2.6, 0, i * craft.reach * 0.8)
        : new Vector3().fromArray(formation[i % formation.length]!).multiplyScalar(1 + Math.floor(i / formation.length));
      const at = slot.applyQuaternion(facing).add(centre);
      const drifting = def.order.kind === 'drift';
      craft.place(craft.large ? at : clearSpot(at, craft.reach, world, this.rng), facing, drifting ? 0 : craft.def.flight.maxSpeed * (craft.large ? 0.5 : 0.7));
      craft.hull *= def.condition;
      craft.shield *= def.condition;
    });
    this.order(unit, def.order);
    return crafts;
  }

  order(unit: Unit, order: OrderDef): void {
    if (unit.squadron) unit.squadron.orders = this.forFighters(order, unit);
    for (const captain of unit.captains) {
      captain.orders =
        order.kind === 'sail' ? { kind: 'sail', path: order.path.map((p) => new Vector3().fromArray(p)), leave: order.leave, throttle: order.throttle }
        : order.kind === 'withdraw' ? { kind: 'sail', path: [exitFrom(captain.craft, this.bounds)], leave: true, throttle: 1 }
        : order.kind === 'drift' ? { kind: 'drift' }
        : { kind: 'fight' };
    }
  }

  private forFighters(order: OrderDef, unit: Unit): Orders {
    switch (order.kind) {
      case 'assault':
        return { kind: 'assault', targets: this.ships(order.units) };
      case 'escort':
        return { kind: 'escort', wards: this.ships(order.units) };
      case 'hold':
        return { kind: 'hold', at: new Vector3().fromArray(order.at) };
      case 'sail':
        return { kind: 'hold', at: new Vector3().fromArray(order.path.at(-1)!) };
      case 'withdraw':
        return { kind: 'withdraw', to: exitFrom(unit.crafts.find((c) => c.alive) ?? unit.crafts[0]!, this.bounds) };
      default:
        return { kind: 'engage' };
    }
  }
}

/** Straight out of the sector from where a ship is. */
export function exitFrom(craft: Craft, bounds: number): Vector3 {
  const out = craft.flight.position.clone().setY(craft.flight.position.y * 0.3);
  if (out.lengthSq() < 1e4) craft.flight.getForward(out);
  return out.setLength(bounds * 1.1);
}

/** The nearest spot to `wanted` that is not inside something solid. */
export function clearSpot(wanted: Vector3, reach: number, world: CollisionWorld, rng: Random): Vector3 {
  const found: CollisionBody[] = [];
  const spot = wanted.clone();
  for (let spread = 20; world.near(spot, reach + 15, found).length > 0 && spread < 900; spread += 12) {
    spot.copy(wanted).add(new Vector3(rng.range(-spread, spread), rng.range(-spread, spread), rng.range(-spread, spread)));
  }
  return spot;
}
