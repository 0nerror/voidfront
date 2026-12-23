import { create } from 'zustand';
import { decide, emptyProfile, evidenceOf, newCareer, type Career, type Profile } from '@/game/career/career';
import { settle, type Report } from '@/game/career/rewards';
import { Random } from '@/game/core/random';
import type { MissionResult } from '@/game/mission/Mission';
import { openVault, type Vault } from '@/persistence/db';
import { autosave, listSaves, loadProfile, saveCopy, saveProfile, type Save } from '@/persistence/saves';

interface CareerState {
  /** Null until storage has been opened. */
  vault: Vault | null;
  saves: Save[];
  profile: Profile;
  career: Career | null;
  report: Report | null;
  /** Said when a save does not reach the disk. */
  trouble: string | null;
  open(): Promise<void>;
  begin(campaign: string, difficulty: string): Promise<void>;
  resume(save: Save): void;
  /** Change the career and save it. */
  commit(next: Career): Promise<void>;
  keepCopy(): Promise<void>;
  remove(save: Save): Promise<void>;
  /** Pay out a finished mission. */
  close(result: MissionResult): Promise<void>;
  choose(option: string): Promise<void>;
}

const failed = 'Could not save. Your progress will be lost when this page closes.';
let opening: Promise<void> | null = null;

export const useCareer = create<CareerState>((set, get) => ({
  vault: null, saves: [], profile: emptyProfile(), career: null, report: null, trouble: null,

  open: () =>
    (opening ??= (async () => {
      const vault = await openVault();
      const [saves, profile] = await Promise.all([listSaves(vault), loadProfile(vault)]);
      set({ vault, saves, profile, trouble: vault.durable ? null : 'This browser will not store saves here. Progress lasts until the page closes.' });
    })()),

  begin: async (campaign, difficulty) => {
    set({ report: null });
    await get().commit(newCareer(campaign, difficulty));
  },

  resume: (save) => set({ career: structuredClone(save.career), report: null }),

  commit: async (career) => {
    const { profile } = get();
    // What was learned about the Gate, and how it ended, outlives the pilot who learned it
    const next: Profile = { evidence: evidenceOf(career, profile), endings: [...new Set([...profile.endings, ...(career.ending ? [career.ending] : [])])] };
    set({ career, profile: next });
    await get().open();
    const vault = get().vault!;
    try {
      await autosave(vault, career);
      await saveProfile(vault, next);
      set({ saves: await listSaves(vault) });
    } catch {
      set({ trouble: failed });
    }
  },

  keepCopy: async () => {
    const { vault, career } = get();
    if (!vault || !career) return;
    try {
      await saveCopy(vault, career);
      set({ saves: await listSaves(vault) });
    } catch {
      set({ trouble: failed });
    }
  },

  remove: async (save) => {
    const { vault } = get();
    if (!vault) return;
    await vault.remove('saves', save.key);
    set({ saves: await listSaves(vault) });
  },

  close: async (result) => {
    const { career } = get();
    if (!career) return;
    const books = settle(career, result, new Random(Date.now() % 2147483647));
    set({ report: books.report });
    await get().commit(books.career);
  },

  choose: async (option) => {
    const { career } = get();
    if (career) await get().commit(decide(career, option));
  },
}));
