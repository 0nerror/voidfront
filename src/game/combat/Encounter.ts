import { Euler, Quaternion, Vector3 } from 'three';
import { doctrines } from '@/data/registry';
import type { DifficultyDef, EncounterDef } from '@/data/schemas';
import { Squadron } from '../ai/Squadron';
import type { Random } from '../core/random';
import type { CollisionBody, CollisionWorld } from '../physics/CollisionWorld';
import type { Craft } from './Craft';
import type { SimEvent } from './events';

interface Group {
  crafts: Craft[];
  squadron: Squadron;
  def: EncounterDef['waves'][number]['groups'][number];
}

/** Quiet time after the last kill, so the explosion gets its moment. */
const CURTAIN = 2.6;
/** Hull restored between waves, as a fraction of full. */
const REPAIR = 0.4;

/** Waves of enemies against the player. Ends when they are all gone, or the player is. */
export class Encounter {
  state: 'quiet' | 'fighting' | 'ending' | 'over' = 'quiet';
  wave = -1;
  time = 0;
  kills = 0;
  shots = 0;
  hits = 0;
  readonly total: number;
  private timer: number;
  private won = false;
  private groups: Group[][] = [];

  /** `spawn` makes a dormant craft for each enemy; the encounter decides when it arrives. */
  constructor(
    readonly def: EncounterDef,
    private readonly player: Craft,
    spawn: (ship: string) => Craft,
    private difficulty: DifficultyDef,
    private readonly rng: Random,
  ) {
    this.groups = def.waves.map((w) => w.groups.map((g) => this.muster(g, Array.from({ length: g.count }, () => spawn(g.ship)))));
    this.total = this.groups.flat().reduce((n, g) => n + g.crafts.length, 0);
    this.timer = def.waves[0]!.delay;
  }

  get remaining(): number {
    return this.groups.flat().filter((g) => g.crafts.some((c) => c.alive)).reduce((n, g) => n + g.crafts.filter((c) => c.alive).length, 0);
  }

  /** Current behaviour of a pilot, for debugging and tests. */
  moodOf(craft: Craft): string | undefined {
    return this.groups.flat().flatMap((g) => g.squadron.brains).find((b) => b.craft === craft)?.mood;
  }

  restart(difficulty: DifficultyDef): void {
    this.difficulty = difficulty;
    this.groups = this.groups.map((wave) => wave.map((g) => this.muster(g.def, g.crafts)));
    for (const g of this.groups.flat()) for (const c of g.crafts) c.alive = false;
    this.state = 'quiet';
    this.wave = -1;
    this.time = this.kills = this.shots = this.hits = 0;
    this.timer = this.def.waves[0]!.delay;
    this.won = false;
  }

  think(dt: number, friends: readonly Craft[], world: CollisionWorld, bounds: number): void {
    for (const g of this.groups[this.wave] ?? []) g.squadron.think(dt, friends, world, bounds);
  }

  update(dt: number, world: CollisionWorld, events: SimEvent[]): void {
    for (const e of events) {
      if (e.type === 'shot' && e.craft === this.player) this.shots++;
      else if (e.type === 'hit' && e.by === this.player) this.hits++;
      else if (e.type === 'destroyed' && e.craft.team === 'hostile') this.kills++;
    }
    if (this.state === 'over') return;
    if (this.state !== 'ending') {
      this.time += dt;
      if (!this.player.alive) this.close(false);
    }
    this.timer -= dt;
    if (this.state === 'fighting' && this.remaining === 0) {
      if (this.wave === this.groups.length - 1) this.close(true);
      else {
        this.state = 'quiet';
        this.timer = this.def.waves[this.wave + 1]!.delay;
        this.player.resupply(REPAIR);
        events.push({ type: 'resupply' });
      }
    }
    if (this.timer > 0) return;
    if (this.state === 'quiet') this.arrive(world, events);
    else if (this.state === 'ending') {
      this.state = 'over';
      const { time, kills, shots, hits, player, won } = this;
      events.push({ type: 'over', result: { won, time, kills, shots, hits, hull: player.hull / player.def.durability.hull } });
    }
  }

  private close(won: boolean): void {
    this.won = won;
    this.state = 'ending';
    this.timer = CURTAIN;
  }

  private muster(def: Group['def'], crafts: Craft[]): Group {
    return { def, crafts, squadron: new Squadron(crafts, doctrines.get(def.doctrine), this.difficulty, this.rng) };
  }

  private arrive(world: CollisionWorld, events: SimEvent[]): void {
    this.wave++;
    this.state = 'fighting';
    const { flight } = this.player;
    for (const { def, crafts } of this.groups[this.wave]!) {
      const [right, up] = def.bearingDeg.map((d) => (d * Math.PI) / 180) as [number, number];
      const level = Math.atan2(-flight.getForward(new Vector3()).x, -flight.getForward(new Vector3()).z);
      const bearing = new Vector3(0, 0, -1).applyEuler(new Euler(up, level - right, 0, 'YXZ'));
      const centre = flight.position.clone().addScaledVector(bearing, def.distance);
      centre.y = Math.max(-500, Math.min(500, centre.y));
      const facing = new Quaternion().setFromEuler(
        new Euler(Math.asin(-bearing.y), Math.atan2(bearing.x, bearing.z), 0, 'YXZ'),
      );
      const formation = doctrines.get(def.doctrine).formation;
      crafts.forEach((craft, i) => {
        const slot = new Vector3().fromArray(formation[i % formation.length]!).applyQuaternion(facing);
        craft.place(clearSpot(centre.clone().add(slot), craft.reach, world, this.rng), facing, craft.def.flight.maxSpeed * 0.8);
        craft.target = this.player;
      });
    }
    events.push({ type: 'wave', index: this.wave, count: this.remaining, total: this.groups.length });
  }
}

/** The nearest spot to `wanted` that is not inside a rock. */
function clearSpot(wanted: Vector3, reach: number, world: CollisionWorld, rng: Random): Vector3 {
  const found: CollisionBody[] = [];
  const spot = wanted.clone();
  for (let spread = 20; world.near(spot, reach + 15, found).length > 0 && spread < 900; spread += 12) {
    spot.copy(wanted).add(new Vector3(rng.range(-spread, spread), rng.range(-spread, spread), rng.range(-spread, spread)));
  }
  return spot;
}
