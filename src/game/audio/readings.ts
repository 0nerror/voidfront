import { Vector3 } from 'three';
import type { Craft } from '../combat/Craft';
import type { SectorSim } from '../sector/SectorSim';
import type { Instruments } from './CockpitAudio';
import type { EngineState } from './EngineAudio';
import type { Situation } from './music/mood';

/** Enemies inside this are part of the fight, metres; and large ones, which are seen from further off. */
const BATTLE_RANGE = 2300;
const CAPITAL_RANGE = 5200;

const ahead = new Vector3();
const rates = new Vector3();

/** What the simulation says, in the terms the sound controllers use. They never see the simulation itself. */
export function engineState(craft: Craft): EngineState {
  const { flight, controls, def } = craft;
  rates.copy(flight.angularVelocity);
  const [pitch, yaw, roll] = def.flight.turnRateDeg;
  const turn = Math.hypot(rates.x / pitch, rates.y / yaw, (rates.z / roll) * 0.4) * (180 / Math.PI);
  return {
    throttle: controls.glide ? 0 : controls.throttle,
    thrust: flight.thrust,
    boost: flight.boostBlend,
    boosting: flight.boosting,
    speed: Math.min(1.4, flight.speed / def.flight.maxSpeed),
    strain: Math.min(1, turn),
    hull: craft.hull / def.durability.hull,
    disrupted: craft.disrupted > 0,
    running: craft.alive,
  };
}

/** Seconds until the ship meets rock on its present course. */
export function timeToImpact(sim: SectorSim): number {
  const { flight } = sim.player;
  const speed = flight.speed;
  if (speed < 35) return Infinity;
  return sim.world.raycast(flight.position, ahead.copy(flight.velocity).divideScalar(speed), speed * 2) / speed;
}

export function instruments(sim: SectorSim, impactIn: number): Instruments {
  const { player } = sim;
  const { durability } = player.def;
  let missile: number | null = null;
  for (const m of player.threats) missile = Math.min(missile ?? Infinity, m.position.distanceTo(player.flight.position));
  return {
    hull: player.hull / durability.hull,
    shield: durability.shield > 0 ? player.shield / durability.shield : 0,
    shielded: durability.shield > 0,
    sinceHit: player.sinceHit,
    disrupted: player.disrupted > 0,
    missile,
    lock: player.arms.lock,
    impactIn,
    outOfBounds: sim.outOfBounds,
    target: player.target,
    weapon: player.arms.missiles.length > 0 ? player.arms.selected : null,
    hostiles: sim.hostiles.reduce((n, h) => n + (h.def.class !== 'object' && sim.detects(h) ? 1 : 0), 0),
  };
}

export function situation(sim: SectorSim, sinceLoss: number): Situation {
  const { player, mission } = sim;
  const at = player.flight.position;
  let near = 0;
  let capital = false;
  let friends = 0;
  for (const c of sim.crafts) {
    if (!c.alive || c.def.class === 'object') continue;
    if (c.team === 'friendly' && !c.large) friends++;
    if (c.team !== 'hostile') continue;
    const range = c.flight.position.distanceTo(at) - c.reach;
    if (c.large) capital ||= range < CAPITAL_RANGE && c.turrets.length > 0;
    else if (range < BATTLE_RANGE) near++;
  }
  let ward = 1;
  if (mission?.state === 'running') {
    for (const o of mission.def.objectives) {
      if (o.kind !== 'protect' || o.optional) continue;
      for (const id of o.units) {
        if (id === 'player') continue;
        const unit = mission.units.get(id);
        if (unit.state === 'present') for (const c of unit.crafts) if (c.alive && c.sinceHit < 20) ward = Math.min(ward, c.hull / (c.def.durability.hull * unit.def.condition));
      }
    }
  }
  return {
    near, capital, ward, sinceLoss, friends: Math.max(1, friends),
    hull: player.alive ? player.hull / player.def.durability.hull : 1,
    shield: player.shield,
    pressed: player.sinceHit < 5 || player.threats.length > 0,
    onDuty: sim.mission !== null || sim.encounter !== null,
  };
}
