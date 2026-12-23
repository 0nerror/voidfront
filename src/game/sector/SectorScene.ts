import { Group, Vector3 } from 'three';
import { environments, factions, ships } from '@/data/registry';
import type { DifficultyDef, SectorDef, ShipDef } from '@/data/schemas';
import type { PilotControls } from '../combat/Craft';
import type { SimEvent } from '../combat/events';
import { Disposer, type Disposable } from '../core/Disposer';
import { CombatFeedback } from '../effects/CombatFeedback';
import { OrdnanceVisuals } from '../effects/OrdnanceVisuals';
import { CraftVisual } from '../entities/CraftVisual';
import { ShipVisual } from '../entities/ShipVisual';
import { AsteroidField } from '../environment/AsteroidField';
import { GATE_NEXT, NavGateVisuals } from '../environment/NavGateVisuals';
import { poseOf } from '../flight/NavCourse';
import type { ShipModel } from '../models/ShipModel';
import { buildSectorWorld } from '../world/buildSectorWorld';
import type { RockField } from '../world/RockField';
import type { SpaceStage } from '../world/SpaceStage';
import { SectorSim } from './SectorSim';

/** Outline ids: the player's ship and cockpit use 1 and 2, enemies and scenery these. */
const PLACED_ID = 16;
const HOSTILE_ID = 20;

/** Every ship definition a sector needs, so models can load before it is built. */
export function shipsIn(sector: SectorDef): ShipDef[] {
  const ids = [...sector.ships.map((s) => s.ship), ...(sector.encounter?.waves.flatMap((w) => w.groups.map((g) => g.ship)) ?? [])];
  return [...new Set(ids)].map((id) => ships.get(id));
}

/** One sector, simulated and drawn. Several can exist; only the visible one is stepped. */
export class SectorScene implements Disposable {
  readonly group = new Group();
  readonly sim: SectorSim;
  readonly player: CraftVisual;
  /** Centre of the far shadow map: the largest thing here. */
  readonly landmark = new Vector3();
  readonly hostiles: CraftVisual[];
  private readonly disposer = new Disposer();
  private readonly rocks: RockField;
  private readonly asteroids: AsteroidField;
  private readonly gates: NavGateVisuals;
  private readonly ordnance: OrdnanceVisuals;
  private readonly feedback: CombatFeedback;

  constructor(private readonly stage: SpaceStage, readonly sector: SectorDef, ship: ShipDef, models: ReadonlyMap<string, ShipModel>, difficulty: DifficultyDef) {
    const { disposer } = this;
    const { shared } = stage.pipeline;
    const modelOf = (def: ShipDef): ShipModel => {
      const model = models.get(def.id);
      if (!model) throw new Error(`Model for "${def.id}" was not loaded`);
      return model;
    };
    this.sim = new SectorSim(ship, sector, modelOf, difficulty);
    this.rocks = disposer.add(buildSectorWorld(this.sim, modelOf));

    const visual = (craft: SectorSim['player'], id: number) =>
      disposer.add(new CraftVisual(shared, craft, modelOf(craft.def), factions.get(craft.def.faction), id));
    this.player = visual(this.sim.player, 1);
    this.hostiles = this.sim.crafts.filter((c) => c.team === 'hostile').map((c, i) => visual(c, HOSTILE_ID + (i % 12)));
    sector.ships.forEach((s, i) => {
      const def = ships.get(s.ship);
      const placed = disposer.add(new ShipVisual(shared, def, modelOf(def), factions.get(def.faction), { objectId: PLACED_ID + (i % 4) }));
      placed.root.position.fromArray(s.position);
      placed.root.quaternion.copy(poseOf(s.rotationDeg));
      placed.setEngines(s.throttle, 0);
      this.group.add(placed.root);
      if (i === 0) this.landmark.copy(placed.root.position);
    });
    this.asteroids = disposer.add(new AsteroidField(shared, environments.get(sector.environment).asteroids.rock, this.rocks));
    this.gates = disposer.add(new NavGateVisuals(shared, this.sim.gates));
    this.ordnance = disposer.add(new OrdnanceVisuals(shared, factions.get(ship.faction).livery, this.sim.ordnance, stage.effects));
    this.feedback = new CombatFeedback(stage.effects, stage.rig, this.sim.player);
    this.group.add(this.player.root, ...this.hostiles.map((h) => h.root), this.asteroids.group, this.gates.group, this.ordnance.group);
  }

  /** Advance one fixed step and return what happened, already shown. */
  step(controls: Readonly<PilotControls>, dt: number): SimEvent[] {
    const { sim, stage } = this;
    sim.step(controls, dt);
    const events = sim.drain();
    for (const event of events) {
      this.feedback.react(event);
      if (event.type !== 'gate') continue;
      const gate = sim.gates[event.index]!;
      stage.effects.burst(gate.position, 1, gate.radius * 0.95, gate.radius * 1.5, 0.45, GATE_NEXT, 0.8, gate.normal);
    }
    this.rocks.update(dt, sim.player.flight.position);
    this.ordnance.step(dt);
    this.feedback.step(dt, sim.crafts);
    return events;
  }

  /** Pose everything for a frame `alpha` of the way through the current step. */
  present(alpha: number, dt: number, inside: boolean, showGates: boolean): void {
    this.player.present(alpha, dt, !inside);
    for (const h of this.hostiles) h.present(alpha, dt);
    this.gates.group.visible = showGates;
    if (this.sim.course) this.gates.update(this.sim.course.next, dt);
  }

  /** Upload what moved. Once per rendered frame. */
  sync(lag: number, eye: Vector3): void {
    for (const h of this.hostiles) h.seenFrom(eye);
    this.asteroids.sync();
    this.ordnance.sync(lag, eye);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.disposer.dispose();
  }
}
