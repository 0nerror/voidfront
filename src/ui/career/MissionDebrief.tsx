import { useEffect } from 'react';
import { characters, missions } from '@/data/registry';
import type { FlightGame } from '@/game/flight/FlightGame';
import { useCareer } from '@/stores/careerStore';
import { formatTime } from '@/ui/format';
import { Decision } from './Decision';
import { Lines } from './Lines';

const FATE = { recovered: 'was picked up unhurt', injured: 'was picked up injured, and will miss two missions', killed: 'was killed' } as const;

export function MissionDebrief({ game, onDone }: { game: FlightGame; onDone(): void }) {
  const { report, career } = useCareer();
  const medalled = Boolean(report?.medal);
  useEffect(() => void (medalled && game.audio.ui('medal')), [game, medalled]);
  if (!report || !career) return null;
  const { result, medal } = report;
  const mission = missions.get(result.mission);
  const waiting = career.undecided === mission.id;
  const ends = result.won && !report.replay && career.ending !== null && (mission.choice?.options.some((o) => o.ending) ?? false);
  const accuracy = result.shots === 0 ? 'No shots fired' : `${Math.round((result.hits / result.shots) * 100)}%`;
  return (
    <div className={`debrief mission ${result.won ? 'won' : 'lost'}`} role="dialog" aria-label="Debrief">
      <h2>{result.won ? 'Mission won' : 'Mission lost'}</h2>
      {medal && <p className={`ribbon medal-${medal}`}>{medal} medal</p>}
      <Lines game={game} mission={mission.id} lines={result.won ? mission.won : mission.lost} career={career} />
      {result.won && !report.replay && <Decision game={game} mission={mission} />}
      <ul className="goals">
        {result.objectives.map((o) => (
          <li key={o.id} className={`${o.state} ${o.optional ? 'optional' : ''}`}>
            {o.text}
          </li>
        ))}
      </ul>
      <dl>
        {report.lines.map((l) => (
          <div key={l.label}>
            <dt>{l.label}</dt>
            <dd>{Math.round(l.amount).toLocaleString('en')}</dd>
          </div>
        ))}
        {report.multiplier !== 1 && (
          <div>
            <dt>{report.replay ? 'Flown before' : `${medal} medal`}</dt>
            <dd>× {report.multiplier.toFixed(2)}</dd>
          </div>
        )}
        <div className="total">
          <dt>Credits earned</dt>
          <dd>{report.total.toLocaleString('en')}</dd>
        </div>
        <div>
          <dt>Merit</dt>
          <dd>{report.merit}</dd>
        </div>
        <div>
          <dt>Time, gun accuracy</dt>
          <dd>
            {formatTime(result.time)}, {accuracy}
          </dd>
        </div>
      </dl>
      {report.promoted && <p className="ribbon">Promoted to {report.promoted}</p>}
      {report.fates.map(({ who, fate }) => (
        <p key={who} className={fate === 'killed' ? 'warning' : 'note'}>
          {characters.get(who).name} {FATE[fate]}.
        </p>
      ))}
      {!waiting && (
        <button className="primary" autoFocus onClick={onDone}>
          {ends ? 'See what came of it' : 'Return to base'}
        </button>
      )}
      {!result.won && <button onClick={() => game.fly()}>Fly it again</button>}
    </div>
  );
}
