import { campaigns, missions, ships } from '@/data/registry';
import { newCareer } from '@/game/career/career';
import { instantAction, missionSortie } from '@/game/career/sortie';
import type { FlightGame, Sortie } from '@/game/flight/FlightGame';

/** What scripts can reach on a page opened with `?capture`: the engine, stopped, and ways to set scenes. */
export const captureKit = {
  ship: (id: string) => ships.get(id),
  instantAction,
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
