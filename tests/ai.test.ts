import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { difficulties, ships } from '@/data/registry';
import { steerNose } from '@/game/ai/steering';
import { neutralControls, FlightModel } from '@/game/physics/FlightModel';
import { arena, STEP } from './support';

describe('steering', () => {
  it('puts the nose on any heading and holds it there', () => {
    for (const heading of [new Vector3(1, 0, 0), new Vector3(0, 0, 1), new Vector3(-0.3, 1, 0.2), new Vector3(0, -1, 0.1)]) {
      const flight = new FlightModel(ships.get('vdm-falx').flight);
      flight.reset(new Vector3(), new Quaternion(), 80);
      const c = { ...neutralControls(), throttle: 0.5 };
      for (let t = 0; t < 6; t += STEP) {
        steerNose(flight, heading, c);
        flight.step(c, STEP);
      }
      expect(flight.getForward(new Vector3()).angleTo(heading)).toBeLessThan(0.03);
    }
  });
});

describe('dogfights', () => {
  it('never exceed the ship: AI pilots use the same bounded controls as people', () => {
    const { sim, fight } = arena();
    const top = ships.get('vdm-falx').flight;
    let fastest = 0;
    fight('hard', 'elite', 3, 40, () => {
      for (const h of sim.hostiles) {
        const c = h.controls;
        for (const v of [c.pitch, c.yaw, c.roll]) expect(Math.abs(v)).toBeLessThanOrEqual(1);
        fastest = Math.max(fastest, h.flight.speed);
        expect(h.hull).toBeLessThanOrEqual(h.def.durability.hull);
      }
    });
    expect(fastest).toBeLessThanOrEqual(top.maxSpeed * top.boost.speed * 1.02);
  });

  it('only the allowed number press the attack at once', () => {
    const { sim, fight } = arena();
    for (const level of ['easy', 'normal']) {
      const allowed = difficulties.get(level).attackers;
      let most = 0;
      fight('elite', level, 5, 120, () => {
        most = Math.max(most, sim.hostiles.filter((h) => sim.encounter!.moodOf(h) === 'attack').length);
      });
      expect(most).toBeGreaterThan(0);
      expect(most).toBeLessThanOrEqual(allowed);
    }
  });

  it('are fought with guns, missiles and flares, not by flying into rocks', () => {
    const { fight } = arena();
    let crashes = 0;
    const seen = new Set<string>();
    for (let seed = 1; seed <= 4; seed++) {
      for (const e of fight('hard', 'hard', seed).events) {
        if ('craft' in e && e.craft.team === 'hostile') seen.add(e.type);
        if (e.type === 'destroyed' && e.craft.team === 'hostile' && !e.by) crashes++;
      }
    }
    for (const type of ['shot', 'launch', 'decoy']) expect(seen).toContain(type);
    expect(crashes).toBeLessThanOrEqual(1);
  });

  it('a competent pilot clears Easy every time', () => {
    const { fight } = arena();
    for (let seed = 1; seed <= 5; seed++) expect(fight('hard', 'easy', seed).result).toMatchObject({ won: true, kills: 6 });
  });

  it('get harder with difficulty, though the ships never change', () => {
    const { fight } = arena();
    const kills = (enemy: string) => [1, 2, 3, 4, 5, 6, 7, 8].reduce((n, seed) => n + fight('hard', enemy, seed, 200).kills, 0);
    const [easy, hard, elite] = [kills('easy'), kills('hard'), kills('elite')];
    expect(easy).toBeGreaterThan(hard);
    expect(hard).toBeGreaterThan(elite);
  });
});

/** Not a test: `npm run balance` prints how each grade of computer pilot fares. */
const graded = process.env.BALANCE;
describe.runIf(graded)('balance report', () => {
  it('runs', { timeout: 120_000 }, () => {
    const { fight } = arena();
    const rounds = 16;
    const lines = difficulties.all().sort((a, b) => a.order - b.order).map(({ id }) => {
      const fights = Array.from({ length: rounds }, (_, seed) => fight(graded!, id, seed + 1));
      const mean = (of: (f: (typeof fights)[number]) => number) => fights.reduce((n, f) => n + of(f), 0) / rounds;
      const won = fights.filter((f) => f.result?.won).length;
      return `${graded} v ${id.padEnd(7)} won ${won}/${rounds}, kills ${mean((f) => f.kills).toFixed(1)}, ${mean((f) => f.result?.time ?? 300).toFixed(0)} s`;
    });
    process.stdout.write(`\n${lines.join('\n')}\n`);
  });
});
