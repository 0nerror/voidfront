import { create } from 'zustand';
import type { LabSettings } from '@/game/lab/GraphicsLab';
import { DEFAULT_STYLE, type StageStats } from '@/game/world/SpaceStage';

interface LabState {
  settings: LabSettings;
  progress: number;
  progressLabel: string;
  error: string | null;
  stats: StageStats | null;
  panelOpen: boolean;
  chrome: boolean;
  set(patch: Partial<LabSettings>): void;
  setProgress(progress: number, label: string): void;
  setError(message: string): void;
  setStats(stats: StageStats): void;
  togglePanel(): void;
  toggleChrome(): void;
}

export const DEFAULT_SETTINGS: LabSettings = {
  shot: 'gate-approach',
  lighting: 'gatefire',
  livery: 'terran',
  ...DEFAULT_STYLE,
  paused: false,
  supersample: false,
};

/** The only bridge between React and the engine. The engine subscribes; it never imports React. */
export const useLab = create<LabState>((set) => ({
  settings: DEFAULT_SETTINGS,
  progress: 0,
  progressLabel: 'Starting',
  error: null,
  stats: null,
  panelOpen: false,
  chrome: true,
  set: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
  setProgress: (progress, progressLabel) => set({ progress, progressLabel }),
  setError: (error) => set({ error }),
  setStats: (stats) => set({ stats }),
  togglePanel: () => set((s) => ({ panelOpen: !s.panelOpen })),
  toggleChrome: () => set((s) => ({ chrome: !s.chrome })),
}));
