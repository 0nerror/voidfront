import { difficulties } from '@/data/registry';
import type { FlightGame } from '@/game/flight/FlightGame';
import type { FightReport } from '@/stores/flightStore';
import { usePreferences } from '@/stores/preferences';
import { formatTime } from '@/ui/format';
import { DifficultyPicker } from './DifficultyPicker';

export function Debrief({ game, result }: { game: FlightGame; result: FightReport }) {
  const best = usePreferences((s) => s.prefs.clears[result.sector]?.[result.difficulty]);
  const rows: Array<[string, string]> = [
    ['Time', formatTime(result.time)],
    ['Kills', String(result.kills)],
    ['Gun accuracy', result.shots === 0 ? 'No shots fired' : `${Math.round((result.hits / result.shots) * 100)}%`],
    ['Hull left', `${Math.round(result.hull * 100)}%`],
    ['Best time', best === undefined ? 'None yet' : `${formatTime(best)}${result.record ? ', new' : ''}`],
  ];
  return (
    <div className={`debrief ${result.won ? 'won' : 'lost'}`} role="dialog" aria-label="Debrief">
      <h2>{result.won ? 'Belt clear' : 'Ship lost'}</h2>
      <dl>
        <div>
          <dt>Difficulty</dt>
          <dd>{difficulties.get(result.difficulty).name}</dd>
        </div>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <DifficultyPicker />
      <button className="primary" autoFocus onClick={() => game.fly()}>
        Fight again
      </button>
      <button onClick={() => game.enterTitle()}>Back to title</button>
    </div>
  );
}
