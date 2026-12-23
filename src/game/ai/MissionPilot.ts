import { Vector3 } from 'three';
import { doctrines } from '@/data/registry';
import type { DifficultyDef } from '@/data/schemas';
import type { Craft } from '../combat/Craft';
import type { Random } from '../core/random';
import type { Objective } from '../mission/Objectives';
import type { SectorSim } from '../sector/SectorSim';
import { FighterBrain } from './FighterBrain';

/** A fighter this close is dealt with before anything else. */
const NUISANCE = 900;

/**
 * Flies the player's ship through a mission by reading its objectives, using only the player's
 * controls. It proves every mission can be finished, and flies the ship behind the debrief.
 */
export class MissionPilot {
  readonly brain: FighterBrain;
  private readonly post = { position: new Vector3(), speed: 0 };
  private decide = 0;

  constructor(private readonly sim: SectorSim, skill: DifficultyDef, rng: Random) {
    this.brain = new FighterBrain(sim.player, doctrines.get('terran-wing'), skill, rng);
    this.brain.cleared = true;
  }

  think(dt: number): void {
    const { sim, brain } = this;
    this.decide -= dt;
    if (this.decide <= 0 || (sim.player.target && !sim.player.target.alive)) {
      this.decide = 1;
      this.choose();
    }
    const goal = sim.mission?.waypoint();
    brain.post = goal || this.post.speed >= 0 ? this.post : null;
    if (goal) this.post.position.copy(goal);
    brain.think(dt, sim.world, sim.sector.boundary);
    // Things worth looking at are not worth ramming
    const scanning = sim.mission?.objectives.list.some((o) => o.state === 'active' && o.def.kind === 'scan');
    if (scanning && goal && !sim.player.target && goal.distanceTo(sim.player.flight.position) < 160) sim.player.controls.throttle = Math.min(sim.player.controls.throttle, 0.12);
  }

  private choose(): void {
    const { sim } = this;
    const { player, mission } = sim;
    const hostiles = sim.hostiles;
    const near = (list: readonly Craft[]) =>
      [...list].sort((a, b) => a.flight.position.distanceTo(player.flight.position) - b.flight.position.distanceTo(player.flight.position))[0] ?? null;
    const fighters = hostiles.filter((h) => !h.large && h.def.class !== 'object');
    const active = mission?.objectives.list.filter((o) => o.state === 'active' && !o.def.optional) ?? [];
    const wanted = this.wanted(active);
    let target = near(wanted);
    const pest = near(fighters);
    const pestilent = pest !== null && pest.flight.position.distanceTo(player.flight.position) < NUISANCE;
    if (pestilent && (!target || (target.large && player.def.class !== 'bomber'))) target = pest;
    // Somewhere to be beats a fight nobody asked for
    if (!target && !mission?.waypoint()) target = pest ?? near(hostiles);
    if (target !== player.target) {
      player.target = target;
      player.targetPart = null;
    }
    const disable = active.find((o) => o.def.kind === 'disable');
    if (target?.large && disable?.def.kind === 'disable' && mission?.units.get(disable.def.unit).crafts.includes(target)) {
      const { system } = disable.def;
      const part = target.parts.find((p) => p.name === system && p.hull > 0);
      if (part) player.targetPart = part;
    }
    const ward = active.flatMap((o) => (o.def.kind === 'protect' || o.def.kind === 'depart' ? mission!.units.ships(o.def.units) : [])).find((c) => c.alive);
    this.post.speed = ward ? ward.flight.speed : 0;
    if (ward) this.post.position.copy(ward.flight.position).addScaledVector(ward.flight.getForward(new Vector3()), ward.reach + 80).setY(ward.flight.position.y + ward.reach * 0.5 + 40);
  }

  private wanted(active: readonly Objective[]): Craft[] {
    const { units } = this.sim.mission ?? {};
    if (!units) return [];
    return active.flatMap(({ def }) => {
      if (def.kind === 'destroy') return units.ships(def.units);
      if (def.kind === 'disable') return units.ships([def.unit]);
      return [];
    }).filter((c) => c.alive);
  }
}
