import { Vector3 } from 'three';
import type { DifficultyDef, ShipClass } from '@/data/schemas';
import type { MissionDef } from '@/data/story';
import type { Craft, Team } from '../combat/Craft';
import type { SimEvent } from '../combat/events';
import type { Random } from '../core/random';
import type { CollisionWorld } from '../physics/CollisionWorld';
import { Dialogue } from './Dialogue';
import { FlightDeck } from './FlightDeck';
import { Objectives } from './Objectives';
import { Latch, type Facts } from './triggers';
import { exitFrom, Units, type Roster } from './Units';

export type WingOrder = 'attack' | 'defend' | 'engage' | 'report' | 'withdraw';

export interface MissionResult {
  mission: string;
  won: boolean;
  time: number;
  shots: number;
  hits: number;
  /** Fraction of the player's hull left. */
  hull: number;
  /** What the player destroyed, or helped destroy if it was large. */
  kills: Partial<Record<ShipClass, number>>;
  objectives: Array<{ id: string; text: string; optional: boolean; state: 'done' | 'failed' | 'open' }>;
  /** Ships under protection that lived. */
  saved: number;
  /** Characters whose ships were destroyed. */
  downed: string[];
}

/** Quiet time between the last deed and the debrief. */
const CURTAIN = 5;
/** Something being protected is in danger below this much hull. */
const DANGER = 0.4;

/** Runs one mission: who arrives when, what is to be done, who says what, and how it ends. */
export class Mission {
  readonly units: Units;
  readonly objectives: Objectives;
  state: 'running' | 'ending' | 'over' = 'running';
  time = 0;
  shots = 0;
  hits = 0;
  won = false;
  private readonly kills: Partial<Record<ShipClass, number>> = {};
  private readonly downed: string[] = [];
  private readonly arrivals: Array<{ id: string; latch: Latch }>;
  private readonly beats: Array<{ latch: Latch; def: MissionDef['beats'][number] }>;
  private readonly facts: Facts;
  private readonly deck: FlightDeck;
  private readonly carriers: Craft[];
  private readonly v = new Vector3();
  private timer = CURTAIN;
  private readonly dialogue: Dialogue;
  private readonly feared = new Set<string>();
  private wingOrder: WingOrder = 'engage';
  private crafts: readonly Craft[] = [];

  constructor(
    readonly def: MissionDef,
    private readonly player: Craft,
    enlist: (key: string, ship: string, team: Team) => Craft,
    difficulty: DifficultyDef,
    rng: Random,
    private readonly bounds: number,
    roster: Roster,
  ) {
    this.units = new Units(def, player, enlist, difficulty, rng, bounds, roster);
    this.objectives = new Objectives(def, this.units, player);
    this.deck = new FlightDeck(player);
    this.dialogue = new Dialogue(def, roster.absent, player);
    this.carriers = this.units.all.filter((u) => u.def.team === 'friendly').flatMap((u) => u.crafts).filter((c) => c.parts.some((p) => p.kind === 'hangar'));
    this.arrivals = def.units.map((u) => ({ id: u.id, latch: new Latch(u.when) }));
    this.beats = def.beats.map((b) => ({ latch: new Latch(b.when), def: b }));
    const { units, objectives } = this;
    const mission = this;
    this.facts = {
      get time() {
        return mission.time;
      },
      objective: (id) => objectives.stateOf(id),
      gone: (id) => units.get(id).state === 'gone' || (units.get(id).state === 'present' && units.get(id).crafts.every((c) => !c.alive)),
      arrived: (id) => units.get(id).state !== 'waiting',
      health: (id) => {
        const unit = units.get(id);
        return unit.state === 'waiting' ? 1 : Math.min(...unit.crafts.map((c) => (c.alive ? c.hull / c.def.durability.hull : unit.departed > 0 ? 1 : 0)));
      },
      distance: ({ unit, point }) => {
        const at = player.flight.position;
        if (point) return at.distanceTo(this.v.fromArray(point));
        if (!unit || units.get(unit).state !== 'present') return Infinity;
        return Math.min(...units.get(unit).crafts.filter((c) => c.alive).map((c) => c.flight.position.distanceTo(at)));
      },
    };
  }

  get wing(): Craft[] {
    return this.units.all.filter((u) => u.def.wing && u.state === 'present').flatMap((u) => u.crafts).filter((c) => c.alive);
  }

  /** What the wing was last told to do. */
  get standing(): WingOrder {
    return this.wingOrder;
  }

  waypoint(): Vector3 | null {
    return this.state === 'running' ? this.objectives.waypoint() : null;
  }

  think(dt: number, crafts: readonly Craft[], world: CollisionWorld): void {
    this.crafts = crafts;
    this.units.think(dt, crafts, world);
  }

  update(dt: number, world: CollisionWorld, events: SimEvent[]): void {
    const happened = events.length;
    for (let i = 0; i < happened; i++) this.record(events[i]!, events);
    if (this.state === 'over') return;
    this.time += dt;
    for (const { id, latch } of this.arrivals) {
      const unit = this.units.get(id);
      if (unit.state !== 'waiting' || !latch.test(this.facts)) continue;
      for (const craft of this.units.arrive(unit, world)) {
        if (this.time > 1) events.push({ type: 'arrived', craft, position: craft.flight.position.clone() });
      }
      if (unit.def.wing && this.wingOrder !== 'engage') this.command(this.wingOrder, []);
    }
    for (const craft of this.units.dismiss()) events.push({ type: 'departed', craft, position: craft.flight.position.clone() });
    if (this.state === 'running') {
      const from = events.length;
      this.objectives.update(dt, this.facts, events);
      for (const e of events.slice(from)) if (e.type === 'objective' && e.state !== 'new') this.dialogue.order(e.state === 'done' ? 'objective' : 'failed');
      this.worry();
      this.deck.update(dt, this.time, this.carriers, events);
      for (const { latch, def } of this.beats) {
        if (!latch.test(this.facts)) continue;
        for (const { who, text } of def.say) this.dialogue.story(who, text, events);
        if (def.order) this.units.order(this.units.get(def.order.unit), def.order.to);
        if (def.lose) this.close(false);
      }
      this.dialogue.update(dt, this.time, () => this.wing, this.crafts, events);
      if (!this.player.alive || this.objectives.anyFailed) this.close(false);
      else if (this.objectives.allDone) this.close(true);
      return;
    }
    if (!this.player.alive && this.won) this.won = false;
    this.timer -= dt;
    if (this.timer > 0) return;
    this.state = 'over';
    events.push({ type: 'mission-over', result: this.result() });
  }

  /** Give the wing an order. They answer, if there is anyone to answer. */
  command(order: WingOrder, events: SimEvent[]): void {
    const { player } = this;
    const wings = this.units.all.filter((u) => u.def.wing && u.state === 'present' && u.squadron);
    const live = this.wing;
    if (live.length === 0) return;
    const answer = live.find((c) => c.pilot) ?? live[0]!;
    if (order === 'report') {
      for (const c of live) {
        const hull = c.hull / c.def.durability.hull;
        this.dialogue.answer(c, hull > 0.75 ? 'fine' : hull > 0.4 ? 'worn' : 'bad', `${Math.round(hull * 100)} percent hull.`, events);
      }
      return;
    }
    if (order === 'attack' && !player.target?.alive) return;
    this.wingOrder = order;
    for (const u of wings) {
      u.squadron!.orders =
        order === 'attack' ? { kind: 'assault', targets: [player.target!] }
        : order === 'defend' ? { kind: 'escort', wards: [player] }
        : order === 'withdraw' ? { kind: 'withdraw', to: exitFrom(answer, this.bounds) }
        : { kind: 'engage' };
    }
    this.dialogue.answer(answer, 'ack', 'Copy.', events);
  }

  private close(won: boolean): void {
    this.won = won;
    this.state = 'ending';
    this.timer = CURTAIN;
    this.objectives.settle(won);
  }

  private result(): MissionResult {
    const { player } = this;
    const guarded = new Set(this.def.objectives.flatMap((o) => (o.kind === 'protect' || o.kind === 'depart' ? o.units : [])));
    const saved = [...guarded].map((id) => this.units.get(id)).reduce((n, u) => n + u.departed + (u.state === 'present' ? u.crafts.filter((c) => c.alive).length : 0), 0);
    return {
      mission: this.def.id, won: this.won, time: this.time, shots: this.shots, hits: this.hits, hull: player.hull / player.def.durability.hull,
      kills: { ...this.kills }, saved, downed: [...this.downed],
      objectives: this.objectives.list
        .filter((o) => o.state !== 'hidden')
        .map((o) => ({ id: o.def.id, text: o.def.text, optional: o.def.optional, state: o.state === 'active' || o.state === 'hidden' ? 'open' : o.state })),
    };
  }

  /** Keep the books, and let people react to what they see. */
  private record(e: SimEvent, events: SimEvent[]): void {
    const { player, dialogue } = this;
    const running = this.state === 'running';
    if (e.type === 'shot' && e.craft === player) this.shots++;
    else if (e.type === 'hit') {
      if (e.by === player) this.hits++;
      if (!running || e.craft === player || e.craft.team !== 'friendly') return;
      if (e.craft.pilot && !e.shielded && e.craft.hull < e.craft.def.durability.hull * 0.45) dialogue.remark(e.craft, 'hurt', events);
      else if (e.craft.large && e.by?.team === 'hostile') dialogue.remark(this.witness(), 'cover', events);
    } else if (e.type === 'destroyed') {
      const { craft, by } = e;
      if (craft.team === 'hostile' && (by === player || (craft.large && craft.hurtBy.has(player)))) {
        this.kills[craft.def.class] = (this.kills[craft.def.class] ?? 0) + 1;
        if (running && by === player && !craft.large && this.kills[craft.def.class]! % 2 === 1) dialogue.remark(this.witness(), 'praise', events);
      } else if (running && craft.team === 'hostile' && by?.pilot) dialogue.remark(by, 'kill', events);
      if (running && craft.large && craft.def.class !== 'object') dialogue.remark(this.witness(), 'large', events, true);
      if (craft.team === 'friendly' && craft.pilot) {
        this.downed.push(craft.pilot);
        dialogue.farewell(craft, events);
      }
    }
  }

  /** Someone in the wing to remark on it, taking turns. */
  private witness(): Craft | undefined {
    const pilots = this.wing.filter((c) => c.pilot);
    return pilots[Math.floor(this.time / 5) % Math.max(1, pilots.length)];
  }

  /** The commander speaks up once for each thing that is about to be lost. */
  private worry(): void {
    for (const { def, state } of this.objectives.list) {
      if (def.kind !== 'protect' || state !== 'active') continue;
      for (const id of def.units) {
        if (id === 'player' || this.feared.has(id) || this.facts.health(id) >= DANGER * Math.min(1, this.units.get(id).def.condition)) continue;
        this.feared.add(id);
        if (this.facts.health(id) > 0) this.dialogue.order('danger');
      }
    }
  }
}
