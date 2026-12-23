import { create } from 'zustand';
import type { Line } from '@/game/audio/Comms';
import type { FlightNotice, FlightPhase } from '@/game/flight/FlightGame';
import type { EncounterResult } from '@/game/combat/events';
import type { StageStats } from '@/game/world/SpaceStage';

export interface FightReport extends EncounterResult {
  sector: string;
  difficulty: string;
  /** Beat the player's fastest victory at this difficulty. */
  record: boolean;
}

interface FlightState {
  phase: FlightPhase;
  /** What is being said on the radio at this moment. */
  line: Line | null;
  /** Which line of a briefing or debrief is being read aloud. */
  reading: string | null;
  notice: FlightNotice | null;
  result: FightReport | null;
  progress: number;
  progressLabel: string;
  error: string | null;
  stats: StageStats | null;
}

/** What the engine tells the interface. Per-frame values bypass this; see FlightGame.onFrame. */
export const useFlight = create<FlightState>(() => ({
  phase: 'loading',
  line: null,
  reading: null,
  notice: null,
  result: null,
  progress: 0,
  progressLabel: 'Starting',
  error: null,
  stats: null,
}));
