import { useEffect, useRef, useState } from 'react';
import { sectors } from '@/data/registry';
import type { FlightGame, FlightNotice } from '@/game/flight/FlightGame';
import { codeName } from '@/game/input/bindings';
import type { Action } from '@/data/schemas';
import { useFlight } from '@/stores/flightStore';
import { usePreferences } from '@/stores/preferences';
import { formatTime } from '@/ui/format';
import { Hud } from '@/ui/hud/Hud';
import { Loading } from '@/ui/Loading';
import { Options } from './Options';
import { TouchControls } from './TouchControls';
import { SECTOR, useFlightGame } from './useFlightGame';

const course = sectors.get(SECTOR).course;

export function FlightScreen({ onLab }: { onLab(): void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const game = useFlightGame(canvasRef);
  const { phase, notice, progress, progressLabel, error } = useFlight();
  const [options, setOptions] = useState(false);
  useEffect(() => {
    if (phase === 'flying') setOptions(false);
  }, [phase]);

  return (
    <>
      <canvas ref={canvasRef} className={`viewport viewport-${phase}`} aria-label="Voidfront flight view" />
      {(!game || error) && <Loading progress={progress} label={progressLabel} error={error} />}
      {game && !error && (
        <div className={`ui phase-${phase}`}>
          {phase !== 'title' && <Hud game={game} />}
          {phase !== 'title' && <Notice notice={notice} />}
          {phase === 'flying' && <TouchControls game={game} />}
          {phase === 'title' && !options && <Title game={game} onOptions={() => setOptions(true)} onLab={onLab} />}
          {phase === 'paused' && !options && <Pause game={game} onOptions={() => setOptions(true)} />}
          {options && phase !== 'flying' && <Options game={game} onClose={() => setOptions(false)} />}
        </div>
      )}
    </>
  );
}

function Title({ game, onOptions, onLab }: { game: FlightGame; onOptions(): void; onLab(): void }) {
  const best = usePreferences((s) => s.prefs.best[SECTOR]?.at(-1));
  return (
    <div className="title">
      <header className="masthead">
        <h1>Voidfront</h1>
        <p>The Shattered Gate</p>
      </header>
      <div className="menu">
        <p className="caption">
          Flight trials, inner approach. Thirteen gates through the belt and around a Dominion battleship. The rocks are real.
        </p>
        <button className="primary" autoFocus onClick={() => game.fly()}>
          Fly
        </button>
        <button onClick={onOptions}>Controls and options</button>
        <button onClick={onLab}>Graphics lab</button>
        <dl className="medals">
          {(['gold', 'silver', 'bronze'] as const).map((m) => (
            <div key={m} className={`medal-${m}`}>
              <dt>{m}</dt>
              <dd>{formatTime(course.medals[m])}</dd>
            </div>
          ))}
          <div>
            <dt>Your best</dt>
            <dd>{best === undefined ? 'None yet' : formatTime(best)}</dd>
          </div>
        </dl>
      </div>
      <Keys />
    </div>
  );
}

const KEY_HELP: ReadonlyArray<readonly [string, readonly Action[]]> = [
  ['Throttle', ['throttleUp', 'throttleDown']],
  ['Roll', ['rollLeft', 'rollRight']],
  ['Yaw', ['yawLeft', 'yawRight']],
  ['Boost', ['boost']],
  ['Glide', ['glide']],
  ['Cockpit', ['toggleView']],
];

function Keys() {
  const bindings = usePreferences((s) => s.prefs.bindings);
  return (
    <ul className="keys" aria-label="Controls">
      <li>
        <kbd>Mouse</kbd> Steer
      </li>
      {KEY_HELP.map(([label, actions]) => {
        const names = actions.map((a) => bindings[a].find((c) => !c.startsWith('Pad:'))).filter((c) => c !== undefined);
        return names.length === 0 ? null : (
          <li key={label}>
            {names.map((c) => (
              <kbd key={c}>{codeName(c)}</kbd>
            ))}
            {label}
          </li>
        );
      })}
    </ul>
  );
}

function Pause({ game, onOptions }: { game: FlightGame; onOptions(): void }) {
  return (
    <div className="pause" role="dialog" aria-label="Paused">
      <h2>Paused</h2>
      <button className="primary" autoFocus onClick={() => game.resume()}>
        Resume
      </button>
      <button onClick={() => game.fly()}>Restart the run</button>
      <button onClick={onOptions}>Controls and options</button>
      <button onClick={() => game.enterTitle()}>Quit to title</button>
    </div>
  );
}

function Notice({ notice }: { notice: FlightNotice | null }) {
  useEffect(() => {
    if (!notice || notice.kind === 'destroyed') return;
    const timer = setTimeout(() => useFlight.setState({ notice: null }), notice.kind === 'finish' ? 9000 : 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice) return null;
  if (notice.kind === 'destroyed') return <div className="notice notice-bad" role="status"><h2>Ship lost</h2></div>;
  if (notice.kind === 'recalled') return <div className="notice" role="status"><h2>Recalled</h2><p>You left the sector.</p></div>;
  return (
    <div className={`notice medal-${notice.medal ?? 'none'}`} role="status">
      <h2>{formatTime(notice.time ?? 0)}</h2>
      <p>
        {notice.medal ? `${notice.medal[0]!.toUpperCase()}${notice.medal.slice(1)} medal` : `Bronze needs ${formatTime(course.medals.bronze)}`}
        {notice.record ? '. New best.' : ''}
      </p>
      <p>Fly through gate 1 again for another run.</p>
    </div>
  );
}
