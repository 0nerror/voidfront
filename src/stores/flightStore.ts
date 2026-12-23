import { create } from 'zustand';
import type { FlightNotice, FlightPhase } from '@/game/flight/FlightGame';
import type { StageStats } from '@/game/world/SpaceStage';

interface FlightState {
  phase: FlightPhase;
  notice: FlightNotice | null;
  progress: number;
  progressLabel: string;
  error: string | null;
  stats: StageStats | null;
}

/** What the engine tells the interface. Per-frame values bypass this; see FlightGame.onFrame. */
export const useFlight = create<FlightState>(() => ({
  phase: 'title',
  notice: null,
  progress: 0,
  progressLabel: 'Starting',
  error: null,
  stats: null,
}));
