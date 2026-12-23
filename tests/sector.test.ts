import { BoxGeometry, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { difficulties, sectors, ships } from '@/data/registry';
import { Autopilot } from '@/game/flight/Autopilot';
import { neutralPilot } from '@/game/combat/Craft';
import type { SimEvent } from '@/game/combat/events';
import { projectMark } from '@/game/flight/HudFrame';
import { NavCourse, type NavGate } from '@/game/flight/NavCourse';
import { CollisionWorld, createContact } from '@/game/physics/CollisionWorld';
import { TriangleBvh } from '@/game/physics/TriangleBvh';
import { SectorSim } from '@/game/sector/SectorSim';
import { buildSectorWorld } from '@/game/world/buildSectorWorld';
import { modelOf } from './support';

const STEP = 1 / 60;
const halberd = ships.get('tcn-halberd');
const sector = sectors.get('inner-approach');
const battleship = modelOf(ships.get('vdm-basilarch'));
const normal = difficulties.get('normal');

/** A sim holding one 100 m cube, 300 m ahead of the start, and nothing else. */
function wallSim(): SectorSim {
  const sim = new SectorSim(halberd, sector, modelOf, normal);
  const shape = new TriangleBvh(new BoxGeometry(100, 100, 100));
  sim.world.add({ shape, position: sim.spawn.position.clone().add(new Vector3(0, 0, -350)), quaternion: new Quaternion(), scale: 1 });
  return sim;
}
function fly(sim: SectorSim, seconds: number, c: Partial<ReturnType<typeof neutralPilot>>): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < seconds / STEP; i++) {
    sim.step({ ...neutralPilot(), ...c }, STEP);
    events.push(...sim.drain());
  }
  return events;
}

describe('triangle tree', () => {
  it('matches a brute-force search', () => {
    const geometry = battleship.geometry;
    const tree = new TriangleBvh(geometry);
    const box = new TriangleBvh(new BoxGeometry(2, 2, 2));
    const hit = { point: new Vector3(), distance: 0 };
    expect(box.closest(new Vector3(3, 0.2, 0.1), 5, hit)).toBe(true);
    expect(hit.distance).toBeCloseTo(2, 5);
    expect(box.closest(new Vector3(3, 0, 0), 1.9, hit)).toBe(false);

    const p = geometry.getAttribute('position');
    for (const probe of [new Vector3(0, 120, -200), new Vector3(90, 40, 100), new Vector3(-30, -60, 300)]) {
      let nearestVertex = Infinity;
      for (let i = 0; i < p.count; i++) nearestVertex = Math.min(nearestVertex, probe.distanceTo(new Vector3().fromBufferAttribute(p, i)));
      expect(tree.closest(probe, 1000, hit)).toBe(true);
      expect(hit.distance).toBeLessThanOrEqual(nearestVertex + 1e-3);
      expect(hit.point.distanceTo(probe)).toBeCloseTo(hit.distance, 3);
    }
  });

  it('collides with scaled, rotated bodies where they are drawn', () => {
    const world = new CollisionWorld();
    const quaternion = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 4);
    world.add({ shape: new TriangleBvh(new BoxGeometry(2, 2, 2)), position: new Vector3(10, 0, 0), quaternion, scale: 3 });
    const contact = createContact();
    const corner = 10 - 3 * Math.SQRT2;
    expect(world.sphere(new Vector3(corner - 1.1, 0, 0), 1, world.bodies, contact)).toBe(false);
    expect(world.sphere(new Vector3(corner - 0.9, 0, 0), 1, world.bodies, contact)).toBe(true);
    expect(contact.normal.x).toBeCloseTo(-1, 2);
  });
});

describe('crashing', () => {
  it('a gentle bump costs nothing', () => {
    const sim = wallSim();
    const events = fly(sim, 60, { throttle: 0.045 });
    expect(events.some((e) => e.type === 'impact')).toBe(true);
    expect(sim.player.hull).toBe(halberd.durability.hull);
    expect(sim.player.shield).toBe(halberd.durability.shield);
  });

  it('never tunnels, even boosting', () => {
    const sim = wallSim();
    for (let i = 0; i < 240; i++) {
      sim.step({ ...neutralPilot(), throttle: 1, boost: true }, STEP);
      if (sim.player.alive) expect(sim.player.flight.position.z).toBeGreaterThan(sim.spawn.position.z - 300);
    }
    expect(sim.drain().some((e) => e.type === 'destroyed')).toBe(true);
  });

  it('returns the pilot with a whole ship', () => {
    const sim = wallSim();
    const events = fly(sim, 6, { throttle: 1 });
    const died = events.findIndex((e) => e.type === 'destroyed');
    expect(died).toBeGreaterThanOrEqual(0);
    expect(events.slice(died).some((e) => e.type === 'respawned')).toBe(true);
    expect(sim.player.alive).toBe(true);
    expect(sim.player.hull).toBe(halberd.durability.hull);
  });

  it('shields recharge after a delay; hull does not', () => {
    const sim = wallSim();
    sim.player.shield = 10;
    sim.player.hull = 50;
    sim.player.flight.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);
    fly(sim, 8, {});
    expect(sim.player.shield).toBe(halberd.durability.shield);
    expect(sim.player.hull).toBe(50);
  });

  it('recalls a pilot who leaves the sector', () => {
    const sim = wallSim();
    sim.player.flight.position.set(0, sector.boundary * 1.49, 0);
    sim.player.flight.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
    expect(sim.outOfBounds).toBe(true);
    expect(fly(sim, 3, { throttle: 1 }).some((e) => e.type === 'recalled')).toBe(true);
    expect(sim.outOfBounds).toBe(false);
  });
});

describe('course timing', () => {
  const gate = (z: number): NavGate => ({ position: new Vector3(0, 0, z), normal: new Vector3(0, 0, -1), radius: 10 });
  const medals = { gold: 1, silver: 2, bronze: 3 };
  const events = { onGate: () => {}, onFinish: () => {} };
  const at = (x: number, z: number) => new Vector3(x, 0, z);

  it('times to better than one step, and needs gates in order', () => {
    const c = new NavCourse([gate(0), gate(-100)], medals, events);
    c.update(at(0, 5), at(0, -5), 1); // crosses half-way through a one second step
    expect(c.state).toBe('running');
    expect(c.elapsed).toBeCloseTo(0.5);
    c.update(at(20, -95), at(20, -105), 0.5); // misses wide
    expect(c.next).toBe(1);
    c.update(at(0, -105), at(0, -85), 0.1);
    expect(c.state).toBe('finished');
    expect(c.elapsed).toBeCloseTo(0.5 + 0.5 + 0.025);
    expect(c.medalFor(c.elapsed)).toBe('silver');
  });

  it('keeps the best run and reports the gap to it', () => {
    const c = new NavCourse([gate(0), gate(-10), gate(-20)], medals, events);
    const lap = (dt: number) => {
      for (const z of [0, -10, -20]) c.update(at(0, z + 4), at(0, z - 6), dt);
    };
    lap(0.5);
    const best = c.bestTime;
    expect(c.delta).toBeNull();
    lap(0.8);
    expect(c.bestTime).toBe(best);
    expect(c.delta).toBeCloseTo(0.6);
    lap(0.3);
    expect(c.bestTime).toBeLessThan(best!);
    expect(c.delta).toBeCloseTo(-0.4); // measured against the run it just beat
  });
});

describe('inner approach', () => {
  const build = () => {
    const sim = new SectorSim(halberd, sector, modelOf, normal);
    return { sim, rocks: buildSectorWorld(sim, modelOf) };
  };

  it('leaves every gate open', () => {
    const { sim, rocks } = build();
    expect(rocks.count).toBe(sector.belts.reduce((n, b) => n + b.count, 0));
    const contact = createContact();
    for (const gate of sim.gates) {
      expect(sim.world.sphere(gate.position, gate.radius, sim.world.bodies, contact)).toBe(false);
    }
  });

  it.each([0.4, 0.8, 1])('can be flown with the same controls a player has (nerve %f)', (nerve) => {
    const { sim, rocks } = build();
    const course = sim.course!;
    const pilot = new Autopilot(nerve);
    const controls = neutralPilot();
    let finish: Extract<SimEvent, { type: 'finish' }> | undefined;
    for (let i = 0; i < 90 / STEP && !finish; i++) {
      pilot.steer(sim.player.flight, sim.gates[course.next]!.position, controls);
      sim.step(controls, STEP);
      rocks.update(STEP, sim.player.flight.position);
      const events = sim.drain();
      expect(events.some((e) => e.type === 'destroyed')).toBe(false);
      finish = events.find((e) => e.type === 'finish');
    }
    expect(finish?.time).toBeLessThan(sector.course!.medals.bronze);
  });
});

describe('HUD marks', () => {
  const camera = new PerspectiveCamera(60, 2, 0.1, 1000);
  const mark = { x: 0, y: 0, onScreen: false, angle: 0 };
  it('centres what is ahead and points toward what is not', () => {
    expect(projectMark(new Vector3(0, 0, -50), camera, mark)).toMatchObject({ x: 0.5, y: 0.5, onScreen: true });
    projectMark(new Vector3(5, 1, 50), camera, mark); // behind, to the right
    expect(mark.onScreen).toBe(false);
    expect(mark.x).toBeGreaterThan(0.9);
    projectMark(new Vector3(0, -400, -50), camera, mark);
    expect(mark.onScreen).toBe(false);
    expect(mark.y).toBeGreaterThan(0.7);
  });
});
