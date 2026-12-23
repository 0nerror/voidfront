import { useEffect, useRef, useState } from 'react';
import type { FlightGame } from '@/game/flight/FlightGame';
import { useFlight } from '@/stores/flightStore';
import { Hud } from '@/ui/hud/Hud';
import { Loading } from '@/ui/Loading';
import { Debrief } from './Debrief';
import { Notice } from './Notice';
import { Options } from './Options';
import { TouchControls } from './TouchControls';
import { Title } from './Title';
import { useFlightGame } from './useFlightGame';

export function FlightScreen({ onLab }: { onLab(): void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const game = useFlightGame(canvasRef);
  const { phase, notice, result, progress, progressLabel, error } = useFlight();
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
          {(phase === 'flying' || phase === 'paused') && <Hud game={game} />}
          {(phase === 'flying' || phase === 'paused') && <Notice notice={notice} />}
          {phase === 'flying' && <TouchControls game={game} />}
          {phase === 'title' && !options && <Title game={game} onOptions={() => setOptions(true)} onLab={onLab} />}
          {phase === 'paused' && !options && <Pause game={game} onOptions={() => setOptions(true)} />}
          {phase === 'debrief' && result && <Debrief game={game} result={result} />}
          {options && phase !== 'flying' && <Options game={game} onClose={() => setOptions(false)} />}
        </div>
      )}
    </>
  );
}

function Pause({ game, onOptions }: { game: FlightGame; onOptions(): void }) {
  return (
    <div className="pause" role="dialog" aria-label="Paused">
      <h2>Paused</h2>
      <button className="primary" autoFocus onClick={() => game.resume()}>
        Resume
      </button>
      <button onClick={() => game.fly()}>{game.sim.encounter ? 'Restart the fight' : 'Restart the run'}</button>
      <button onClick={onOptions}>Controls and options</button>
      <button onClick={() => game.enterTitle()}>Quit to title</button>
    </div>
  );
}
