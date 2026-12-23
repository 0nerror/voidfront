import { create } from 'zustand';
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
  /** Radio traffic still to be shown, oldest first. */
  comms: Array<{ id: number; who: string; text: string }>;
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
  comms: [],
  notice: null,
  result: null,
  progress: 0,
  progressLabel: 'Starting',
  error: null,
  stats: null,
}));

/** More than this many waiting and the oldest is dropped: old news is no use in a fight. */
const BACKLOG = 5;
let spoken = 0;

export function hear(who: string, text: string): void {
  useFlight.setState((s) => ({ comms: [...s.comms, { id: ++spoken, who, text }].slice(-BACKLOG) }));
}
