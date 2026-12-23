import { useEffect } from 'react';
import { sectors } from '@/data/registry';
import type { Action, SectorDef } from '@/data/schemas';
import type { FlightGame } from '@/game/flight/FlightGame';
import { codeName } from '@/game/input/bindings';
import { usePreferences } from '@/stores/preferences';
import { formatTime } from '@/ui/format';
import { DifficultyPicker } from './DifficultyPicker';
import { SECTORS } from './useFlightGame';

const TABS = SECTORS.map((id) => sectors.get(id));

export function Title({ game, onOptions, onLab }: { game: FlightGame; onOptions(): void; onLab(): void }) {
  const selected = usePreferences((s) => s.prefs.sector);
  const set = usePreferences((s) => s.set);
  const sector = sectors.get(selected);
  useEffect(() => game.select(selected), [game, selected]);
  return (
    <div className="title">
      <header className="masthead">
        <h1>Voidfront</h1>
        <p>The Shattered Gate</p>
      </header>
      <div className="menu">
        <div className="tabs" role="group" aria-label="Activity">
          {TABS.map((t) => (
            <button key={t.id} aria-pressed={t.id === selected} onClick={() => set({ sector: t.id })}>
              {t.encounter ? 'Dogfight' : 'Time trial'}
            </button>
          ))}
        </div>
        {sector.encounter ? <Fight sector={sector} /> : <Trial sector={sector} />}
        <button className="primary" autoFocus onClick={() => game.fly()}>
          {sector.encounter ? 'Fight' : 'Fly'}
        </button>
        <button onClick={onOptions}>Controls and options</button>
        <button onClick={onLab}>Graphics lab</button>
      </div>
      <Keys actions={sector.encounter ? [...WEAPON_KEYS, ...FLIGHT_KEYS] : FLIGHT_KEYS} />
    </div>
  );
}

function Fight({ sector }: { sector: SectorDef }) {
  const best = usePreferences((s) => s.prefs.clears[sector.id]?.[s.prefs.difficulty]);
  return (
    <>
      <p className="caption">Dominion interceptors are hunting in the outer belt. Three waves: one, then two, then three. Rock stops bolts and breaks locks.</p>
      <DifficultyPicker />
      <p className="best">Best time {best === undefined ? 'None yet' : formatTime(best)}</p>
    </>
  );
}

function Trial({ sector }: { sector: SectorDef }) {
  const best = usePreferences((s) => s.prefs.best[sector.id]?.at(-1));
  if (!sector.course) return null;
  const { medals } = sector.course;
  return (
    <>
      <p className="caption">Thirteen gates through the belt and around a Dominion battleship. The rocks are real.</p>
      <dl className="medals">
        {(['gold', 'silver', 'bronze'] as const).map((m) => (
          <div key={m} className={`medal-${m}`}>
            <dt>{m}</dt>
            <dd>{formatTime(medals[m])}</dd>
          </div>
        ))}
        <div>
          <dt>Your best</dt>
          <dd>{best === undefined ? 'None yet' : formatTime(best)}</dd>
        </div>
      </dl>
    </>
  );
}

type KeyHelp = readonly [string, readonly Action[]];
const WEAPON_KEYS: readonly KeyHelp[] = [
  ['Guns', ['firePrimary']],
  ['Missile', ['fireSecondary']],
  ['Missile type', ['cycleSecondary']],
  ['Flare', ['decoy']],
  ['Target', ['targetAhead', 'targetNext']],
];
const FLIGHT_KEYS: readonly KeyHelp[] = [
  ['Throttle', ['throttleUp', 'throttleDown']],
  ['Roll', ['rollLeft', 'rollRight']],
  ['Yaw', ['yawLeft', 'yawRight']],
  ['Boost', ['boost']],
  ['Glide', ['glide']],
  ['Cockpit', ['toggleView']],
];

function Keys({ actions }: { actions: readonly KeyHelp[] }) {
  const bindings = usePreferences((s) => s.prefs.bindings);
  return (
    <ul className="keys" aria-label="Controls">
      <li>
        <kbd>Mouse</kbd> Steer
      </li>
      {actions.map(([label, wanted]) => {
        const names = wanted.map((a) => bindings[a].find((c) => !c.startsWith('Pad:'))).filter((c) => c !== undefined);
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
