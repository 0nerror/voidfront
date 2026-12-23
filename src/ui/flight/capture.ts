import { campaigns, missions, ships } from '@/data/registry';
import { decide, newCareer } from '@/game/career/career';
import { settle } from '@/game/career/rewards';
import { instantAction, missionSortie } from '@/game/career/sortie';
import { Random } from '@/game/core/random';
import { useCareer } from '@/stores/careerStore';
import type { FlightGame, Sortie } from '@/game/flight/FlightGame';

/** What scripts can reach on a page opened with `?capture`: the engine, stopped, and ways to set scenes. */
export const captureKit = {
  ship: (id: string) => ships.get(id),
  instantAction,
  /** Put a pilot in the ready room who has won the first `won` missions of a campaign and taken the first choice each time. */
  async career(campaign: string, won: number): Promise<void> {
    let career = newCareer(campaign, 'normal');
    for (const id of campaigns.get(campaign).missions.slice(0, won)) {
      const mission = missions.get(id);
      const objectives = mission.objectives.map((o) => ({ id: o.id, text: o.text, optional: o.optional, state: 'done' as const }));
      career = settle(career, { mission: id, won: true, time: 200, hull: 0.8, kills: { 'multirole-fighter': 4 }, saved: 0, downed: [], shots: 400, hits: 120, objectives }, new Random(1)).career;
      if (career.undecided && id !== campaigns.get(campaign).missions.at(-1)) career = decide(career, mission.choice!.options[0]!.id);
    }
    await useCareer.getState().commit(career);
  },
  /** A mission as a new pilot of its campaign would fly it. */
  mission(id: string, difficulty = 'normal'): Sortie {
    const campaign = campaigns.all().find((c) => c.missions.includes(id))!;
    return missionSortie(newCareer(campaign.id, difficulty), missions.get(id), null);
  },
};

declare global {
  interface Window {
    __voidfront?: FlightGame;
    __kit?: typeof captureKit;
  }
}
