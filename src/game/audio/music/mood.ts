import type { Mood } from '@/data/sound';
import { clamp } from '../../core/math';

/** What is happening, as far as the music is concerned. */
export interface Situation {
  /** Hostile fighters close enough to matter. */
  near: number;
  /** Friends who are flying, the player included. */
  friends: number;
  /** A large hostile ship in range, or a friendly one under attack. */
  capital: boolean;
  /** 0..1 */
  hull: number;
  shield: number;
  /** Hit in the last few seconds, or a missile coming. */
  pressed: boolean;
  /** Health of the worst off of the ships being protected, 0..1. */
  ward: number;
  /** Seconds since a friend was destroyed. */
  sinceLoss: number;
  /** Somebody has orders here, so quiet is only a lull. */
  onDuty: boolean;
}

/** Seconds a mood must be out of date before the music lets it go. */
const LINGER: Partial<Record<Mood, number>> = { critical: 9, major: 10, combat: 7 };
const RANK: Partial<Record<Mood, number>> = { explore: 0, patrol: 1, combat: 2, major: 3, critical: 4 };

export function moodOf(s: Situation): Mood {
  if (s.near === 0 && !s.capital) return s.onDuty ? 'patrol' : 'explore';
  const dire = s.hull < 0.32 || (s.shield <= 0 && s.hull < 0.6 && s.pressed) || s.ward < 0.35 || s.sinceLoss < 14 || s.near >= s.friends * 4 + 2;
  return dire ? 'critical' : s.capital ? 'major' : 'combat';
}

export function furyOf(s: Situation): number {
  if (s.near === 0 && !s.capital) return 0;
  return clamp(0.18 + s.near * 0.09 + (s.capital ? 0.2 : 0) + (s.pressed ? 0.2 : 0) + (1 - s.hull) * 0.3, 0, 1);
}

/** Rises at once and falls slowly, so the score follows the fight and not every pass within it. */
export class MoodKeeper {
  mood: Mood = 'patrol';
  fury = 0;
  private stale = 0;

  reset(): void {
    this.mood = 'patrol';
    this.fury = this.stale = 0;
  }

  update(dt: number, s: Situation): void {
    const now = moodOf(s);
    if (now === this.mood) this.stale = 0;
    else if ((RANK[now] ?? 0) > (RANK[this.mood] ?? 0)) {
      this.mood = now;
      this.stale = 0;
    } else {
      this.stale += dt;
      if (this.stale > (LINGER[this.mood] ?? 0)) {
        this.mood = now;
        this.stale = 0;
      }
    }
    const fury = furyOf(s);
    this.fury += (fury - this.fury) * (1 - Math.exp(-dt * (fury > this.fury ? 1.2 : 0.18)));
  }
}
