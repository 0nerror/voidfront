import { BoxGeometry, Quaternion, Ray, Vector3 } from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { difficulties, sectors, ships, weapons } from '@/data/registry';
import type { GunDef, MissileDef } from '@/data/schemas';
import { Craft, neutralPilot, type PilotControls } from '@/game/combat/Craft';
import type { SimEvent } from '@/game/combat/events';
import { Ordnance } from '@/game/combat/Ordnance';
import { angleOff, leadPoint, pickAhead, pickNext } from '@/game/combat/targeting';
import { CollisionWorld } from '@/game/physics/CollisionWorld';
import { TriangleBvh } from '@/game/physics/TriangleBvh';
import { SectorSim } from '@/game/sector/SectorSim';
import { modelOf, STEP } from './support';

const halberd = ships.get('tcn-halberd');
const falx = ships.get('vdm-falx');
const laser = weapons.get('pulse-laser') as GunDef;
const seeker = weapons.get('seeker') as MissileDef;

/** Two ships in empty space: the player at the origin facing -Z, an enemy somewhere ahead. */
class Range {
  readonly world = new CollisionWorld();
  readonly ordnance = new Ordnance();
  readonly player = new Craft(0, halberd, 'friendly', modelOf(halberd).hardpoints);
  readonly enemy = new Craft(1, falx, 'hostile', modelOf(falx).hardpoints);
  readonly events: SimEvent[] = [];

  constructor(distance: number, enemySpeed = 0) {
    this.player.place(new Vector3(), new Quaternion(), 0);
    this.enemy.place(new Vector3(0, 0, -distance), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2), enemySpeed);
    this.enemy.controls.throttle = enemySpeed / falx.flight.maxSpeed;
    this.player.target = this.enemy;
  }

  run(seconds: number, controls: Partial<PilotControls> = {}, each?: () => void): SimEvent[] {
    const from = this.events.length;
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      Object.assign(this.player.controls, neutralPilot(), controls);
      each?.();
      for (const c of [this.player, this.enemy]) {
        c.remember();
        if (!c.alive) continue;
        c.step(STEP, this.world, this.events);
        if (c.alive) c.arms.step(STEP, c, this.world, this.ordnance, this.events);
      }
      this.ordnance.step(STEP, [this.player, this.enemy], this.world, this.events);
    }
    return this.events.slice(from);
  }

  wall(z: number, size = 60): void {
    this.world.add({ shape: new TriangleBvh(new BoxGeometry(size, size, 2)), position: new Vector3(0, 0, z), quaternion: new Quaternion(), scale: 1 });
  }
}
const count = (events: SimEvent[], type: SimEvent['type']) => events.filter((e) => e.type === type).length;

describe('ray casting', () => {
  it('agrees with a brute-force search on a real hull', () => {
    const geometry = modelOf(falx).geometry;
    const tree = new TriangleBvh(geometry);
    const p = geometry.getAttribute('position');
    const [a, b, c, at] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    const hit = { normal: new Vector3(), distance: 0 };
    let struck = 0;
    for (let i = 0; i < 60; i++) {
      const origin = new Vector3(Math.sin(i) * 30, Math.cos(i * 1.7) * 30, Math.sin(i * 2.3) * 30);
      const ray = new Ray(origin, new Vector3(Math.sin(i * 5) * 3, 0, Math.cos(i * 3) * 4).sub(origin).normalize());
      let nearest = Infinity;
      for (let k = 0; k < p.count; k += 3) {
        const t = ray.intersectTriangle(a.fromBufferAttribute(p, k), b.fromBufferAttribute(p, k + 1), c.fromBufferAttribute(p, k + 2), false, at);
        if (t) nearest = Math.min(nearest, t.distanceTo(origin));
      }
      const found = tree.raycast(ray, 100, hit);
      expect(found).toBe(nearest < 100);
      if (!found) continue;
      struck++;
      expect(hit.distance).toBeCloseTo(nearest, 3);
      expect(hit.normal.dot(ray.direction)).toBeLessThanOrEqual(0);
    }
    expect(struck).toBeGreaterThan(10);
  });

  it('works through scale and rotation', () => {
    const world = new CollisionWorld();
    world.add({ shape: new TriangleBvh(new BoxGeometry(2, 2, 2)), position: new Vector3(0, 0, -50), quaternion: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2), scale: 5 });
    const normal = new Vector3();
    expect(world.raycast(new Vector3(0.3, 0.2, 0), new Vector3(0, 0, -1), 100, normal)).toBeCloseTo(45, 3);
    expect(normal.z).toBeCloseTo(1, 3);
    expect(world.raycast(new Vector3(0.3, 0.2, 0), new Vector3(0, 0, -1), 40)).toBe(Infinity);
    expect(world.raycast(new Vector3(0.3, 0.2, 0), new Vector3(0, 0, 1), 100)).toBe(Infinity);
  });
});

describe('guns', () => {
  it('the lead point is where the target will be when the bolt arrives', () => {
    const r = new Range(500, 120);
    const aim = leadPoint(r.player, r.enemy, laser.speed, new Vector3());
    const seconds = aim.length() / laser.speed;
    const then = r.enemy.flight.position.clone().addScaledVector(r.enemy.flight.velocity, seconds);
    expect(aim.distanceTo(then)).toBeLessThan(0.01);
    expect(aim.distanceTo(r.enemy.flight.position)).toBeGreaterThan(50);
  });

  it('shields absorb hits before the hull does, and spill over exactly', () => {
    const { enemy, player } = new Range(100);
    enemy.shield = 10;
    enemy.damage(30, [], player, 1, 2);
    expect(enemy.shield).toBe(0);
    expect(enemy.hull).toBeCloseTo(falx.durability.hull - 40); // 10 stopped, 20 doubled
  });

  it('kills a still target and credits the shooter', () => {
    const r = new Range(300);
    const events = r.run(5, { firePrimary: true });
    const kill = events.find((e) => e.type === 'destroyed');
    expect(kill).toMatchObject({ craft: r.enemy, by: r.player });
  });

  it('bolts take time to arrive and stop at rock', () => {
    const r = new Range(400);
    expect(count(r.run(0.4, { firePrimary: true }), 'hit')).toBe(0);
    expect(count(r.run(0.6, { firePrimary: true }), 'hit')).toBeGreaterThan(0);
    const blocked = new Range(400);
    blocked.wall(-200);
    const events = blocked.run(2, { firePrimary: true });
    expect(count(events, 'hit')).toBe(0);
    expect(count(events, 'ricochet')).toBeGreaterThan(10);
  });

  it('run dry when held, then recover', () => {
    const r = new Range(5000);
    const events = r.run(12, { firePrimary: true });
    expect(count(events, 'dry')).toBeGreaterThan(0);
    const shots = count(events, 'shot') * laser.energy;
    expect(shots).toBeLessThanOrEqual(r.player.arms.def.capacitor + r.player.arms.def.recharge * 12 + laser.energy);
    r.run(8);
    expect(r.player.arms.energy).toBe(r.player.arms.def.capacitor);
  });
});

describe('missiles', () => {
  const lockAndFire = (r: Range) => {
    r.run(seeker.lockSeconds + 0.1);
    expect(r.player.arms.lock).toBe(1);
    r.run(STEP * 2, { fireSecondary: true });
    expect(r.ordnance.missiles).toHaveLength(1);
  };

  it('stay on the rail without a lock, and use no ammunition', () => {
    const r = new Range(600);
    const before = r.player.arms.missile!.ammo;
    const events = r.run(0.5, { fireSecondary: true });
    expect(count(events, 'refused')).toBe(1);
    expect(r.player.arms.missile!.ammo).toBe(before);
  });

  it('chase down a crossing target', () => {
    const r = new Range(700, 130);
    lockAndFire(r);
    expect(r.enemy.threats.length + r.run(0.1).length).toBeGreaterThan(0);
    r.run(6);
    expect(r.enemy.shield + r.enemy.hull).toBeLessThan(falx.durability.shield + falx.durability.hull - 30);
  });

  it('lose the lock behind rock, and hit the rock', () => {
    const r = new Range(700);
    lockAndFire(r);
    r.wall(-350, 200);
    const events = r.run(6);
    expect(count(events, 'detonation')).toBe(1);
    expect(r.enemy.hull).toBe(falx.durability.hull);
    expect(r.player.arms.lock).toBe(0);
  });

  it('can be drawn off by flares', () => {
    let fooled = 0;
    for (let i = 0; i < 12; i++) {
      const r = new Range(700, 100);
      for (let k = 0; k < i * 3; k++) r.ordnance.rng.next();
      lockAndFire(r);
      r.run(0.8);
      r.enemy.controls.decoy = true;
      r.run(STEP);
      r.enemy.controls.decoy = false;
      r.run(5);
      if (r.enemy.hull === falx.durability.hull && r.enemy.shield === falx.durability.shield) fooled++;
    }
    expect(fooled).toBeGreaterThan(4);
    expect(fooled).toBeLessThan(12);
  });

  it('rockets need no lock and fly straight', () => {
    const r = new Range(500);
    r.player.arms.cycle();
    expect(r.player.arms.missile!.weapon.guidance).toBe('none');
    const events = r.run(0.5, { fireSecondary: true });
    expect(count(events, 'launch')).toBeGreaterThan(0);
    r.run(2);
    expect(r.enemy.shield).toBeLessThan(falx.durability.shield);
  });
});

describe('targeting', () => {
  it('picks what is under the crosshair, and cycles through the rest', () => {
    const at = (x: number, z: number, id: number) => {
      const c = new Craft(id, falx, 'hostile', modelOf(falx).hardpoints);
      c.place(new Vector3(x, 0, z), new Quaternion(), 0);
      return c;
    };
    const { player } = new Range(100);
    const [near, ahead, behind] = [at(80, -80, 1), at(10, -600, 2), at(0, 200, 3)];
    expect(pickAhead(player, [near, ahead, behind])).toBe(ahead);
    expect(pickNext(ahead, [near, ahead, behind])).toBe(behind);
    expect(pickNext(behind, [near, ahead, behind])).toBe(near);
    expect(pickAhead(player, [])).toBeNull();
    expect(angleOff(player, behind.flight.position)).toBeCloseTo(Math.PI);
  });
});

describe('encounter', () => {
  let sim: SectorSim;
  beforeEach(() => {
    sim = new SectorSim(halberd, sectors.get('ambush-belt'), modelOf, difficulties.get('easy'));
  });
  const step = (seconds: number): SimEvent[] => {
    const events: SimEvent[] = [];
    for (let t = 0; t < seconds; t += STEP) {
      sim.step(neutralPilot(), STEP);
      events.push(...sim.drain());
    }
    return events;
  };
  const killAll = () => {
    for (const h of sim.hostiles) h.damage(9999, [], sim.player);
  };

  it('brings each wave in turn, resupplies between them, and ends in victory', () => {
    const { waves } = sim.encounter!.def;
    const player = sim.player;
    for (const [i, wave] of waves.entries()) {
      const arrival = step(wave.delay + 0.1).find((e) => e.type === 'wave');
      const expected = wave.groups.reduce((n, g) => n + g.count, 0);
      expect(arrival).toMatchObject({ index: i, count: expected });
      expect(player.target).not.toBeNull();
      player.hull = 30;
      player.arms.missile!.ammo = 0;
      killAll();
      const after = step(0.1);
      const last = i === waves.length - 1;
      expect(count(after, 'resupply')).toBe(last ? 0 : 1);
      if (!last) {
        expect(player.arms.missile!.ammo).toBe(player.arms.missile!.capacity);
        expect(player.hull).toBeGreaterThan(30);
      }
    }
    expect(step(4).find((e) => e.type === 'over')).toMatchObject({ result: { won: true } });
  });

  it('ends in defeat when the player dies, and can be fought again', () => {
    step(4);
    sim.player.damage(9999, []);
    expect(step(4).find((e) => e.type === 'over')).toMatchObject({ result: { won: false } });
    sim.restart(difficulties.get('hard'));
    expect(sim.player.alive).toBe(true);
    expect(sim.hostiles).toHaveLength(0);
    expect(count(step(4), 'wave')).toBe(1);
  });

  it('turns a runaway round without healing them', () => {
    step(4);
    sim.player.hull = 40;
    sim.player.flight.position.set(0, 0, sim.sector.boundary * 1.6);
    expect(count(step(0.1), 'recalled')).toBe(1);
    expect(sim.player.hull).toBe(40);
    expect(sim.outOfBounds).toBe(false);
  });
});
