import { useEffect, useState } from 'react';
import { ACTIONS, type Action } from '@/data/schemas';
import type { FlightGame } from '@/game/flight/FlightGame';
import { codeName } from '@/game/input/bindings';
import { useFlight } from '@/stores/flightStore';
import { defaultPreferences, rebind, usePreferences } from '@/stores/preferences';
import { Group, Slider, Toggle } from '@/ui/controls';

const LABELS: Record<Action, string> = {
  pitchUp: 'Nose up',
  pitchDown: 'Nose down',
  yawLeft: 'Yaw left',
  yawRight: 'Yaw right',
  rollLeft: 'Roll left',
  rollRight: 'Roll right',
  throttleUp: 'Throttle up',
  throttleDown: 'Throttle down',
  fullThrottle: 'Full throttle',
  fullStop: 'Full stop',
  boost: 'Boost (hold)',
  glide: 'Glide (hold)',
  firePrimary: 'Fire guns',
  fireSecondary: 'Fire missile',
  decoy: 'Drop flare',
  cycleSecondary: 'Change missile type',
  targetAhead: 'Target ahead',
  targetNext: 'Next target',
  targetPart: 'Next ship system',
  orderAttack: 'Wing: attack my target',
  orderDefend: 'Wing: cover me',
  orderEngage: 'Wing: fight at will',
  orderReport: 'Wing: report',
  orderWithdraw: 'Wing: go home',
  toggleView: 'Switch view',
  restart: 'Restart',
  pause: 'Pause',
};

export function Options({ game, onClose }: { game: FlightGame; onClose(): void }) {
  const { prefs, set } = usePreferences();
  const stats = useFlight((s) => s.stats);
  const [listening, setListening] = useState<Action | null>(null);

  useEffect(() => {
    if (!listening) return;
    game.input.listen((code) => {
      if (code) set({ bindings: rebind(usePreferences.getState().prefs.bindings, listening, code) });
      setListening(null);
    });
    return () => game.input.listen(null);
  }, [game, listening, set]);

  return (
    <section className="options" role="dialog" aria-label="Controls and options">
      <header>
        <h2>Controls and options</h2>
        <button className="primary" onClick={onClose}>
          Done
        </button>
      </header>
      <div className="options-body">
        <Group title="Handling">
          <Slider label="Steering sensitivity" value={prefs.sensitivity} min={0.3} max={2.5} onChange={(sensitivity) => set({ sensitivity })} />
          <Toggle label="Invert pitch" value={prefs.invertPitch} onChange={(invertPitch) => set({ invertPitch })} />
          <Toggle label="Mouse springs back to centre" value={prefs.recentre} onChange={(recentre) => set({ recentre })} />
          <Toggle label="Level the wings for me" value={prefs.autoLevel} onChange={(autoLevel) => set({ autoLevel })} />
        </Group>
        <Group title="View">
          <Toggle label="Cockpit view" value={prefs.view === 'cockpit'} onChange={(on) => set({ view: on ? 'cockpit' : 'chase' })} />
          <Toggle label="Fly-past before missions" value={prefs.cinematics} onChange={(cinematics) => set({ cinematics })} />
          <Slider label="Camera shake" value={prefs.shake} min={0} max={1} onChange={(shake) => set({ shake })} />
          <Toggle label="Supersample 1.5x" value={prefs.supersample} onChange={(supersample) => set({ supersample })} />
          {stats && (
            <p className="note stats">
              {stats.fps.toFixed(0)} fps, {stats.drawCalls} draws, {stats.width}×{stats.height}
            </p>
          )}
        </Group>
        <Group title="Sound">
          <Slider label="Effects" value={prefs.volume} min={0} max={1} onChange={(volume) => set({ volume })} />
          <Slider label="Music" value={prefs.music} min={0} max={1} onChange={(music) => set({ music })} />
        </Group>
        <Group title="Controls">
          <p className="note">Pick a row, then press a key, mouse button or gamepad control. Esc cancels.</p>
          <ul className="bindings">
            {ACTIONS.map((action) => (
              <li key={action}>
                <button aria-pressed={listening === action} onClick={() => setListening(listening === action ? null : action)}>
                  <span>{LABELS[action]}</span>
                  <span className="codes">
                    {listening === action
                      ? 'Press a control'
                      : prefs.bindings[action].map((c) => <kbd key={c}>{codeName(c)}</kbd>)}
                    {listening !== action && prefs.bindings[action].length === 0 && 'Not set'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <button className="reset" onClick={() => set({ bindings: defaultPreferences().bindings })}>
            Reset controls
          </button>
        </Group>
      </div>
    </section>
  );
}
