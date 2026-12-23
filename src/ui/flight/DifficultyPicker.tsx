import { difficulties } from '@/data/registry';
import { usePreferences } from '@/stores/preferences';

const LEVELS = difficulties.all().sort((a, b) => a.order - b.order);

export function DifficultyPicker() {
  const chosen = usePreferences((s) => s.prefs.difficulty);
  const set = usePreferences((s) => s.set);
  return (
    <div className="levels" role="group" aria-label="Difficulty">
      {LEVELS.map((d) => (
        <button key={d.id} aria-pressed={d.id === chosen} onClick={() => set({ difficulty: d.id })}>
          {d.name}
        </button>
      ))}
    </div>
  );
}
