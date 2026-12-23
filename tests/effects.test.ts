import { Color, PlaneGeometry, Vector3, type Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { factions } from '@/data/registry';
import { EffectsSystem } from '@/game/effects/EffectsSystem';
import { InstancePool } from '@/game/effects/InstancePool';
import { DemoFlight } from '@/game/lab/DemoFlight';
import { SharedUniforms } from '@/game/rendering/SharedUniforms';

describe('InstancePool', () => {
  const make = () => new InstancePool(new PlaneGeometry(1, 1), 4, { aA: 4 }, () => ({ life: 0, tag: 0 }));

  it('reuses objects and refuses to exceed capacity', () => {
    const pool = make();
    const all = new Set(pool.items);
    for (let round = 0; round < 5; round++) {
      for (let i = 0; i < 4; i++) expect(all.has(pool.spawn()!)).toBe(true);
      expect(pool.spawn()).toBeNull();
      pool.update(() => false);
      expect(pool.count).toBe(0);
    }
    expect(new Set(pool.items)).toEqual(all);
  });

  it('keeps survivors packed when one in the middle dies', () => {
    const pool = make();
    for (let i = 0; i < 4; i++) pool.spawn()!.tag = i;
    pool.update((it) => it.tag !== 1);
    pool.upload((it, i, a) => (a.aA![i * 4] = it.tag));
    expect(pool.geometry.instanceCount).toBe(3);
    expect(pool.items.slice(0, 3).map((i) => i.tag).sort()).toEqual([0, 2, 3]);
  });
});

describe('EffectsSystem', () => {
  const create = () => new EffectsSystem(new SharedUniforms(), factions.get('veyr').livery, factions.get('terran').livery);

  it('burns out completely after a barrage', () => {
    const fx = create();
    for (let i = 0; i < 12; i++) fx.explosion(new Vector3(i, 0, 0), 8);
    fx.chainExplosion(new Vector3(), new Vector3(100, 0, 0), 20, 6, 1);
    fx.missile(new Vector3(), new Vector3(0, 0, -90), 1);
    fx.update(1 / 60);
    fx.sync();
    expect(fx.liveCount).toBeGreaterThan(200);
    for (let i = 0; i < 60 * 8; i++) fx.update(1 / 60);
    expect(fx.liveCount).toBe(0);
  });

  it('stays inside its budget when flooded', () => {
    const fx = create();
    for (let i = 0; i < 300; i++) fx.explosion(new Vector3(), 10);
    expect(fx.liveCount).toBeLessThanOrEqual(400 + 900 + 96 + 120 + 24);
  });

  it('moves bolts at muzzle speed plus the shooter\'s velocity', () => {
    const fx = create();
    const color = new Color('#ffffff');
    fx.bolt(new Vector3(), new Vector3(0, 0, -1), { speed: 600, color, radius: 0.1, length: 5, life: 5, inherit: new Vector3(0, 0, -100) });
    for (let i = 0; i < 60; i++) fx.update(1 / 60);
    fx.sync();
    const bolts = fx.group.children[0] as Mesh;
    expect(bolts.geometry.getAttribute('aHead').array[2]).toBeCloseTo(-700, 0);
  });
});

describe('DemoFlight', () => {
  it('flies nose-first along a smooth closed path', () => {
    const f = new DemoFlight();
    const nose = new Vector3();
    let worst = 1;
    for (let i = 0; i < 60 * 90; i++) {
      f.fixedUpdate(1 / 60);
      nose.set(0, 0, -1).applyQuaternion(f.quaternion);
      worst = Math.min(worst, nose.dot(f.velocity.clone().normalize()));
      expect(f.previous.quaternion.angleTo(f.quaternion)).toBeLessThan(0.06);
    }
    expect(worst).toBeGreaterThan(0.97);
  });

  it('boosts while held and settles after', () => {
    const f = new DemoFlight();
    f.boostHeld = true;
    for (let i = 0; i < 120; i++) f.fixedUpdate(1 / 60);
    const fast = f.velocity.length();
    f.boostHeld = false;
    for (let i = 0; i < 300; i++) f.fixedUpdate(1 / 60);
    expect(fast).toBeGreaterThan(f.velocity.length() * 2);
    expect(f.boost).toBeLessThan(0.01);
  });
});
