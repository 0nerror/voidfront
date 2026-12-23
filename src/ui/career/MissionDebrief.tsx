import { useState } from 'react';
import { characters, missions } from '@/data/registry';
import { meets } from '@/game/career/career';
import type { FlightGame } from '@/game/flight/FlightGame';
import { useCareer } from '@/stores/careerStore';
import { formatTime } from '@/ui/format';
import { Lines } from './Lines';

const FATE = { recovered: 'was picked up unhurt', injured: 'was picked up injured, and will miss two missions', killed: 'was killed' } as const;

export function MissionDebrief({ game, onDone }: { game: FlightGame; onDone(): void }) {
  const { report, career, profile, choose } = useCareer();
  const [answered, setAnswered] = useState<string | null>(null);
  if (!report || !career) return null;
  const { result, medal } = report;
  const mission = missions.get(result.mission);
  const waiting = career.undecided === mission.id;
  const option = mission.choice?.options.find((o) => o.id === answered);
  const accuracy = result.shots === 0 ? 'No shots fired' : `${Math.round((result.hits / result.shots) * 100)}%`;
  return (
    <div className={`debrief mission ${result.won ? 'won' : 'lost'}`} role="dialog" aria-label="Debrief">
      <h2>{result.won ? 'Mission won' : 'Mission lost'}</h2>
      {medal && <p className={`ribbon medal-${medal}`}>{medal} medal</p>}
      <Lines lines={result.won ? mission.won : mission.lost} career={career} />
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
      {waiting && mission.choice && (
        <div className="choice">
          <p>{mission.choice.prompt}</p>
          {mission.choice.options.filter((o) => meets(career, profile, o.requires)).map((o) => (
            <button
              key={o.id}
              onClick={() => {
                setAnswered(o.id);
                void choose(o.id);
              }}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
      {option && <Lines lines={option.reply} career={career} />}
      {!waiting && (
        <button className="primary" autoFocus onClick={onDone}>
          {option?.ending ? 'See what came of it' : 'Return to base'}
        </button>
      )}
      {!result.won && <button onClick={() => game.fly()}>Fly it again</button>}
    </div>
  );
}
