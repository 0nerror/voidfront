import { Vector3 } from 'three';
import type { MissionDef, ObjectiveDef } from '@/data/story';
import type { Craft } from '../combat/Craft';
import type { SimEvent } from '../combat/events';
import { clamp } from '../core/math';
import { Latch, type Facts } from './triggers';
import type { Units } from './Units';

export type ObjectiveState = 'hidden' | 'active' | 'done' | 'failed';

export interface Objective {
  readonly def: ObjectiveDef;
  state: ObjectiveState;
  /** Short progress note: "2 left", "40%". */
  detail: string;
  /** Seconds it has been active. */
  age: number;
  readonly latch: Latch;
  /** Seconds spent on each unit being scanned. */
  readonly scanned: Map<Craft, number>;
}

/** Watches the battle and keeps the list of things to do. */
export class Objectives {
  readonly list: Objective[];
  private readonly goal = new Vector3();

  constructor(mission: MissionDef, private readonly units: Units, private readonly player: Craft) {
    this.list = mission.objectives.map((def) => ({ def, state: 'hidden', detail: '', age: 0, latch: new Latch(def.when), scanned: new Map() }));
  }

  stateOf(id: string): ObjectiveState {
    return this.list.find((o) => o.def.id === id)?.state ?? 'hidden';
  }

  /** Protection counts as done only once everything else that is required is. */
  get allDone(): boolean {
    const required = this.list.filter((o) => !o.def.optional && o.def.kind !== 'protect');
    return required.length > 0 ? required.every((o) => o.state === 'done') : false;
  }

  get anyFailed(): boolean {
    return this.list.some((o) => !o.def.optional && o.state === 'failed');
  }

  /** The first active objective with a place to go to. */
  waypoint(): Vector3 | null {
    return this.nextStop(false) ?? this.nextStop(true);
  }

  /** Required places come before optional ones. */
  private nextStop(optional: boolean): Vector3 | null {
    for (const o of this.list) {
      if (o.state !== 'active' || o.def.optional !== optional) continue;
      if (o.def.kind === 'reach' && o.def.unit === 'player') return this.goal.fromArray(o.def.at);
      if (o.def.kind === 'scan') {
        const next = this.nearestUnscanned(o);
        if (next) return this.goal.copy(next.flight.position);
      }
    }
    return null;
  }

  update(dt: number, facts: Facts, events: SimEvent[]): void {
    for (const o of this.list) {
      if (o.state === 'hidden' && o.latch.test(facts)) this.set(o, 'active', events, 'new');
      if (o.state !== 'active') continue;
      o.age += dt;
      const verdict = this.judge(o, dt, facts, events);
      if (verdict) this.set(o, verdict, events, verdict);
      else if (o.def.limit !== undefined) {
        const left = o.def.limit - o.age;
        if (left <= 0) this.set(o, 'failed', events, 'failed');
        else o.detail = `${o.detail ? `${o.detail}, ` : ''}${Math.ceil(left)} s`;
      }
    }
  }

  /** At the end, everything still being protected was. */
  settle(won: boolean): void {
    for (const o of this.list) if (o.state === 'active' && o.def.kind === 'protect') o.state = won ? 'done' : 'failed';
  }

  private set(o: Objective, state: ObjectiveState, events: SimEvent[], news: 'new' | 'done' | 'failed'): void {
    o.state = state;
    o.detail = '';
    events.push({ type: 'objective', id: o.def.id, text: o.def.text, state: news, optional: o.def.optional });
  }

  private judge(o: Objective, dt: number, facts: Facts, events: SimEvent[]): 'done' | 'failed' | null {
    const { def } = o;
    const { units } = this;
    switch (def.kind) {
      case 'destroy': {
        const wanted = def.units.map((id) => units.get(id));
        const left = wanted.reduce((n, u) => n + (u.state === 'waiting' ? u.crafts.length : u.crafts.filter((c) => c.alive).length), 0);
        if (wanted.some((u) => u.departed > 0) && left === 0) return 'failed';
        o.detail = `${left} left`;
        return left === 0 ? 'done' : null;
      }
      case 'disable': {
        const unit = units.get(def.unit);
        const ship = unit.crafts[0]!;
        if (unit.state === 'waiting') return null;
        const systems = ship.parts.filter((p) => p.name === def.system);
        const broken = systems.every((p) => p.hull <= 0);
        if (!ship.alive) return broken || !def.intact ? 'done' : 'failed';
        const left = systems.reduce((n, p) => n + p.hull / p.max, 0) / Math.max(1, systems.length);
        o.detail = `${Math.round(left * 100)}%`;
        return broken ? 'done' : null;
      }
      case 'protect':
      case 'depart': {
        const wanted = def.units.map((id) => units.get(id));
        const total = wanted.reduce((n, u) => n + u.crafts.length, 0);
        const lost = wanted.reduce((n, u) => n + (u.state === 'waiting' ? 0 : u.crafts.filter((c) => !c.alive).length - u.departed), 0);
        const away = wanted.reduce((n, u) => n + u.departed, 0);
        if (total - lost < def.keep) return 'failed';
        const hurt = Math.min(...def.units.map((id) => facts.health(id)));
        o.detail = def.kind === 'depart' ? `${away} of ${total} away` : total > 1 ? `${total - lost} of ${total}` : `hull ${Math.round(hurt * 100)}%`;
        return def.kind === 'depart' && away >= def.keep && away + lost === total ? 'done' : null;
      }
      case 'reach': {
        this.goal.fromArray(def.at);
        const travellers = def.unit === 'player' ? [this.player] : units.get(def.unit).crafts;
        const live = travellers.filter((c) => c.alive);
        if (def.unit !== 'player' && units.get(def.unit).state !== 'waiting' && live.length === 0) return 'failed';
        const nearest = Math.min(...live.map((c) => c.flight.position.distanceTo(this.goal)));
        if (Number.isFinite(nearest)) o.detail = nearest > 1000 ? `${(nearest / 1000).toFixed(1)} km` : `${Math.round(nearest / 10) * 10} m`;
        return nearest < def.radius ? 'done' : null;
      }
      case 'scan': {
        const wanted = def.units.flatMap((id) => units.get(id).crafts);
        for (const c of wanted) {
          if (!c.alive || o.scanned.get(c)! >= def.seconds) continue;
          const close = c.flight.position.distanceTo(this.player.flight.position) - (c.large ? c.reach * 0.6 : 0) < def.range;
          const time = clamp((o.scanned.get(c) ?? 0) + (close ? dt : -dt * 0.5), 0, def.seconds);
          o.scanned.set(c, time);
          if (time < def.seconds || !def.collect) continue;
          c.alive = false;
          events.push({ type: 'departed', craft: c, position: c.flight.position.clone() });
        }
        const finished = wanted.filter((c) => (o.scanned.get(c) ?? 0) >= def.seconds).length;
        const current = Math.max(0, ...wanted.map((c) => o.scanned.get(c) ?? 0).filter((t) => t < def.seconds));
        o.detail = `${finished} of ${wanted.length}${current > 0 ? `, ${Math.round((current / def.seconds) * 100)}%` : ''}`;
        return finished === wanted.length ? 'done' : null;
      }
      case 'survive':
        o.detail = `${Math.max(0, Math.ceil(def.seconds - o.age))} s`;
        return o.age >= def.seconds ? 'done' : null;
    }
  }

  private nearestUnscanned(o: Objective): Craft | null {
    if (o.def.kind !== 'scan') return null;
    let best: Craft | null = null;
    let distance = Infinity;
    for (const c of this.units.ships(o.def.units)) {
      if (!c.alive || (o.scanned.get(c) ?? 0) >= o.def.seconds) continue;
      const d = c.flight.position.distanceToSquared(this.player.flight.position);
      if (d < distance) {
        distance = d;
        best = c;
      }
    }
    return best;
  }
}
