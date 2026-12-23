import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ships } from '@/data/registry';
import type { FlightDef } from '@/data/schemas';
import { autoLevel } from '@/game/flight/assists';
import { FlightModel, neutralControls, type FlightControls } from '@/game/physics/FlightModel';

const def = ships.get('tcn-halberd').flight;
const STEP = 1 / 60;

function launch(speed: number, d: FlightDef = def): FlightModel {
  const f = new FlightModel(d);
  f.reset(new Vector3(), new Quaternion(), speed);
  return f;
}
function run(f: FlightModel, seconds: number, c: Partial<FlightControls>): FlightModel {
  const controls = { ...neutralControls(), ...c };
  for (let i = 0; i < Math.round(seconds / STEP); i++) f.step(controls, STEP);
  return f;
}
/** Angle between where the nose points and where the ship is going. */
const slip = (f: FlightModel) => f.getForward(new Vector3()).angleTo(f.velocity);

describe('stick directions', () => {
  it('pitch up raises the nose, yaw right turns right, roll right drops the right wing', () => {
    expect(run(launch(60), 0.3, { pitch: 1 }).getForward(new Vector3()).y).toBeGreaterThan(0.05);
    expect(run(launch(60), 0.3, { yaw: 1 }).getForward(new Vector3()).x).toBeGreaterThan(0.05);
    expect(new Vector3(1, 0, 0).applyQuaternion(run(launch(60), 0.3, { roll: 1 }).quaternion).y).toBeLessThan(-0.05);
  });
});

describe('speed', () => {
  it('settles at the throttle setting and never passes max speed without boost', () => {
    expect(run(launch(0), 8, { throttle: 1 }).speed).toBeCloseTo(def.maxSpeed, 0);
    expect(run(launch(150), 8, { throttle: 0.5 }).speed).toBeCloseTo(def.maxSpeed / 2, 0);
    expect(run(launch(100), 8, {}).speed).toBeLessThan(0.5);
  });

  it('turning never creates speed', () => {
    const f = launch(def.maxSpeed);
    let top = 0;
    for (let i = 0; i < 600; i++) {
      f.step({ ...neutralControls(), throttle: 1, pitch: Math.sin(i / 20), yaw: Math.cos(i / 33) }, STEP);
      top = Math.max(top, f.speed);
    }
    expect(top).toBeLessThanOrEqual(def.maxSpeed + 0.5);
  });
});

describe('momentum', () => {
  it('the nose leads and the flight path catches up', () => {
    const f = run(launch(def.maxSpeed), 0.8, { throttle: 1, pitch: 1 });
    expect(slip(f)).toBeGreaterThan(0.1);
    expect(slip(run(f, 2, { throttle: 1 }))).toBeLessThan(0.02);
  });

  it('a heavier ship drifts more and accelerates less', () => {
    const heavy = { ...def, mass: def.mass * 2 };
    const turn = { throttle: 1, pitch: 1 };
    expect(slip(run(launch(140, heavy), 0.8, turn))).toBeGreaterThan(slip(run(launch(140), 0.8, turn)) * 1.2);
    expect(run(launch(0, heavy), 1, { throttle: 1 }).speed).toBeLessThan(run(launch(0), 1, { throttle: 1 }).speed * 0.7);
  });

  it('gliding keeps course and speed while the nose swings', () => {
    const f = run(launch(120), 1.5, { glide: true, yaw: 1 });
    expect(f.speed).toBeCloseTo(120, 3);
    expect(f.velocity.clone().normalize().z).toBeCloseTo(-1, 5);
    expect(slip(f)).toBeGreaterThan(0.8);
  });
});

describe('handling', () => {
  it('turns best near the corner speed', () => {
    const at = (v: number) => launch(v).turnAuthority();
    const corner = at(def.maxSpeed * def.cornerSpeed);
    expect(corner).toBeCloseTo(1, 2);
    expect(at(0)).toBeLessThan(corner);
    expect(at(def.maxSpeed)).toBeLessThan(at(0));
  });

  it('boost is faster but turns wider', () => {
    const plain = run(launch(def.maxSpeed), 1.5, { throttle: 1, pitch: 1 });
    const boosted = run(launch(def.maxSpeed), 1.5, { throttle: 1, pitch: 1, boost: true });
    expect(boosted.speed).toBeGreaterThan(plain.speed);
    expect(Math.abs(boosted.angularVelocity.x)).toBeLessThan(Math.abs(plain.angularVelocity.x) * 0.75);
  });
});

describe('boost tank', () => {
  it('lasts as long as the ship data says, then refills after a pause', () => {
    const f = run(launch(100), def.boost.seconds - 0.1, { throttle: 1, boost: true });
    expect(f.boosting).toBe(true);
    run(f, 0.2, { throttle: 1, boost: true });
    expect(f.boostCharge).toBe(0);
    expect(f.boosting).toBe(false);
    run(f, def.boost.rechargeDelay + def.boost.rechargeSeconds + 0.1, {});
    expect(f.boostCharge).toBe(1);
  });

  it('holding boost on an empty tank does not stutter', () => {
    const f = run(launch(100), def.boost.seconds + 0.1, { boost: true });
    let starts = 0;
    let was = f.boosting;
    for (let i = 0; i < 180; i++) {
      f.step({ ...neutralControls(), boost: true }, STEP);
      if (f.boosting && !was) starts++;
      was = f.boosting;
    }
    expect(starts).toBeLessThanOrEqual(1);
  });
});

describe('auto level', () => {
  it.each([-2.6, -0.8, 0.5, 1.7, 3])('rights a ship banked %f rad and holds it there', (bank) => {
    const f = launch(60);
    f.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), bank);
    for (let i = 0; i < 60 * 12; i++) {
      const c = { ...neutralControls(), throttle: 0.4 };
      autoLevel(c, f.quaternion);
      f.step(c, STEP);
    }
    expect(new Vector3(0, 1, 0).applyQuaternion(f.quaternion).y).toBeGreaterThan(0.99);
  });

  it('leaves the pilot alone while they roll', () => {
    const c = { ...neutralControls(), roll: -0.7 };
    autoLevel(c, new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1));
    expect(c.roll).toBe(-0.7);
  });
});
