import { useEffect, useRef, useState, type PointerEvent, type WheelEvent } from 'react';
import { campaigns, missions, ships } from '@/data/registry';
import { activeShip } from '@/game/career/career';
import { fit } from '@/game/career/fitting';
import type { FlightGame } from '@/game/flight/FlightGame';
import { useCareer } from '@/stores/careerStore';
import { useFlight } from '@/stores/flightStore';
import { Database } from '@/ui/career/Database';
import { Ending } from '@/ui/career/Ending';
import { MissionDebrief } from '@/ui/career/MissionDebrief';
import { ReadyRoom } from '@/ui/career/ReadyRoom';
import { Hud } from '@/ui/hud/Hud';
import { Loading } from '@/ui/Loading';
import { Comms } from './Comms';
import { Debrief } from './Debrief';
import { Notice } from './Notice';
import { Options } from './Options';
import { Title } from './Title';
import { TouchControls } from './TouchControls';
import { useFlightGame } from './useFlightGame';

/** Whether a mission closes on a choice that ends the campaign. */
const endsHere = (id: string): boolean => missions.get(id).choice?.options.some((o) => o.ending) ?? false;

/** What the flight bay is being used for. */
type Bay = 'career' | 'database';

export function FlightScreen({ onLab, onSound }: { onLab(): void; onSound(): void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const game = useFlightGame(canvasRef);
  const { phase, notice, result, progress, progressLabel, error } = useFlight();
  const { career, report, open } = useCareer();
  const [options, setOptions] = useState(false);
  const [bay, setBay] = useState<Bay>('career');
  const [ended, setEnded] = useState(false);
  useEffect(() => void open(), [open]);
  useEffect(() => {
    if (phase === 'flying') setOptions(false);
  }, [phase]);

  const toReadyRoom = () => {
    const now = useCareer.getState().career;
    if (!game || !now) return;
    const { ship, loadout } = activeShip(now);
    setBay('career');
    void game.enterHangar(campaigns.get(now.campaign).faction, fit(ships.get(ship), loadout).ship);
  };
  const toDatabase = () => {
    if (!game) return;
    setBay('database');
    void game.enterHangar('terran', ships.get('tcn-halberd'));
  };
  const toTitle = () => void game?.enterTitle();
  const orbit = {
    onPointerMove: (e: PointerEvent) => phase === 'hangar' && e.buttons > 0 && game?.orbit(e.movementX * 0.008, e.movementY * 0.006),
    onWheel: (e: WheelEvent) => phase === 'hangar' && game?.orbit(0, 0, Math.exp(e.deltaY * 0.0011)),
  };
  const playing = phase === 'flying' || phase === 'paused';

  return (
    <>
      <canvas ref={canvasRef} className={`viewport viewport-${phase}`} aria-label="Voidfront flight view" {...orbit} />
      {(!game || phase === 'loading' || error) && <Loading progress={progress} label={progressLabel} error={error} />}
      {game && !error && phase !== 'loading' && (
        <div className={`ui phase-${phase}`} onClickCapture={(e) => (e.target as Element).closest('button, summary, input[type=checkbox]') && game.audio.ui('click')}>
          {playing && <Hud game={game} />}
          {playing && <Notice notice={notice} />}
          {playing && <Comms />}
          {phase === 'flying' && <TouchControls game={game} />}
          {phase === 'title' && !options && (
            <Title game={game} onOptions={() => setOptions(true)} onDatabase={toDatabase} onLab={onLab} onSound={onSound} onCareer={toReadyRoom} />
          )}
          {phase === 'hangar' && bay === 'career' && career && !options && !ended && <ReadyRoom game={game} onOptions={() => setOptions(true)} onTitle={toTitle} onEnding={() => setEnded(true)} />}
          {phase === 'hangar' && bay === 'database' && <Database game={game} onClose={toTitle} />}
          {(phase === 'hangar' || phase === 'debrief') && ended && <Ending onDone={() => { setEnded(false); toTitle(); }} />}
          {phase === 'paused' && !options && <Pause game={game} onOptions={() => setOptions(true)} onLeave={game.onMission ? toReadyRoom : toTitle} />}
          {phase === 'debrief' && result && <Debrief game={game} result={result} onTitle={toTitle} />}
          {phase === 'debrief' && !result && report && !ended && (
            <MissionDebrief
              game={game}
              onDone={() => {
                // The ending plays once, straight after the choice that brought it about
                const { career: now, report: last } = useCareer.getState();
                const ends = Boolean(now?.ending && last && !last.replay && last.result.won && endsHere(last.result.mission));
                if (ends) setEnded(true);
                else toReadyRoom();
              }}
            />
          )}
          {options && phase !== 'flying' && <Options game={game} onClose={() => setOptions(false)} />}
        </div>
      )}
    </>
  );
}

function Pause({ game, onOptions, onLeave }: { game: FlightGame; onOptions(): void; onLeave(): void }) {
  return (
    <div className="pause" role="dialog" aria-label="Paused">
      <h2>Paused</h2>
      <button className="primary" autoFocus onClick={() => game.resume()}>
        Resume
      </button>
      <button onClick={() => game.fly()}>{game.onMission ? 'Restart the mission' : game.sim.encounter ? 'Restart the fight' : 'Restart the run'}</button>
      <button onClick={onOptions}>Controls and options</button>
      <button onClick={onLeave}>{game.onMission ? 'Abandon the mission' : 'Quit to title'}</button>
    </div>
  );
}
