import { describe, expect, it } from 'vitest';
import { campaigns, missions } from '@/data/registry';
import { newCareer } from '@/game/career/career';
import { settle } from '@/game/career/rewards';
import { Random } from '@/game/core/random';
import { flyMission } from './support';

const SEEDS = 8;

/**
 * Every mission of a campaign, flown to a win on Normal by a computer pilot in the ship a new
 * pilot starts with, using only the player's controls. Each campaign is its own test file so
 * that they run side by side.
 */
export function provesWinnable(id: string): void {
  const campaign = campaigns.get(id);
  describe(campaign.title, () => {
    it.each(campaign.missions)('%s can be won, and pays', (missionId) => {
      for (let seed = 1; seed <= SEEDS; seed++) {
        const { result, sim } = flyMission(missionId, 'hard', 'normal', seed);
        if (!result?.won) continue;
        const required = result.objectives.filter((o) => !o.optional);
        expect(required.every((o) => o.state === 'done')).toBe(true);
        expect(result.objectives.every((o) => o.state !== 'open' || o.optional)).toBe(true);
        for (const c of sim.crafts) expect(c.flight.position.toArray().every(Number.isFinite)).toBe(true);
        const { career, report } = settle(newCareer(id, 'normal'), result, new Random(1));
        expect(report.total).toBeGreaterThan(2000);
        expect(career.won[missionId]?.times).toBe(1);
        expect(career.undecided).toBe(missions.get(missionId).choice ? missionId : null);
        return;
      }
      throw new Error(`${missionId} was never won in ${SEEDS} attempts`);
    }, 60_000);
  });
}
