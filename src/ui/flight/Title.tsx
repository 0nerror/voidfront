import { useState } from 'react';
import { campaigns, difficulties, economies, factions, sectors } from '@/data/registry';
import type { Action, SectorDef } from '@/data/schemas';
import { rankOf } from '@/game/career/career';
import { instantAction } from '@/game/career/sortie';
import type { FlightGame } from '@/game/flight/FlightGame';
import { codeName } from '@/game/input/bindings';
import type { Save } from '@/persistence/saves';
import { useCareer } from '@/stores/careerStore';
import { usePreferences } from '@/stores/preferences';
import { formatTime } from '@/ui/format';
import { DifficultyPicker } from './DifficultyPicker';

type View = 'main' | 'campaigns' | 'saves' | 'instant';

export interface TitleProps {
  game: FlightGame;
  onOptions(): void;
  onDatabase(): void;
  onLab(): void;
  onSound(): void;
  /** A career has been chosen: go to its ready room. */
  onCareer(): void;
}

export function Title(props: TitleProps) {
  const [view, setView] = useState<View>('main');
  const back = () => setView('main');
  return (
    <div className="title">
      <header className="masthead">
        <h1>Voidfront</h1>
        <p>The Shattered Gate</p>
      </header>
      {view === 'main' && <Main {...props} go={setView} />}
      {view === 'campaigns' && <Campaigns onCareer={props.onCareer} onBack={back} />}
      {view === 'saves' && <Saves onCareer={props.onCareer} onBack={back} />}
      {view === 'instant' && <Instant game={props.game} onBack={back} />}
    </div>
  );
}

const pilotLine = (save: Save): string => `${rankOf(save.career).name}, ${Object.keys(save.career.won).length} missions flown`;

function Main({ go, onOptions, onDatabase, onLab, onSound, onCareer }: TitleProps & { go(view: View): void }) {
  const saves = useCareer((s) => s.saves);
  const trouble = useCareer((s) => s.trouble);
  const resume = useCareer((s) => s.resume);
  const latest = saves[0];
  return (
    <div className="menu">
      {latest && (
        <button
          className="primary"
          autoFocus
          onClick={() => {
            resume(latest);
            onCareer();
          }}
        >
          Continue
          <small>
            {campaigns.get(latest.career.campaign).title}. {pilotLine(latest)}
          </small>
        </button>
      )}
      <button className={latest ? '' : 'primary'} autoFocus={!latest} onClick={() => go('campaigns')}>
        New campaign
      </button>
      {saves.length > 0 && <button onClick={() => go('saves')}>Saved games</button>}
      <button onClick={() => go('instant')}>Instant action</button>
      <button onClick={onDatabase}>Database</button>
      <button onClick={onOptions}>Controls and options</button>
      <button onClick={onLab}>Graphics lab</button>
      <button onClick={onSound}>Sound room</button>
      {trouble && <p className="warning">{trouble}</p>}
    </div>
  );
}

function Campaigns({ onCareer, onBack }: { onCareer(): void; onBack(): void }) {
  const list = campaigns.all().sort((a, b) => a.order - b.order);
  const [chosen, setChosen] = useState(list[0]!.id);
  const difficulty = usePreferences((s) => s.prefs.difficulty);
  const endings = useCareer((s) => s.profile.endings);
  const replaces = useCareer((s) => s.saves.some((save) => save.kind === 'auto' && save.career.campaign === chosen));
  const begin = useCareer((s) => s.begin);
  const campaign = campaigns.get(chosen);
  const house = factions.get(campaign.faction);
  const pay = economies.get('standard').mission[difficulty] ?? 0;
  return (
    <div className="sheet campaigns">
      <div className="houses" role="group" aria-label="Campaign">
        {list.map((c) => {
          const { slots } = factions.get(c.faction).livery;
          return (
            <button key={c.id} aria-pressed={c.id === chosen} onClick={() => setChosen(c.id)} style={{ '--a': slots.primary.base, '--b': slots.secondary.base, '--c': slots.accent.base } as React.CSSProperties}>
              <i />
              <b>{c.title}</b>
              <span>{factions.get(c.faction).name}</span>
            </button>
          );
        })}
      </div>
      <div className="premise">
        <h2>{campaign.title}</h2>
        <p className="creed">{house.creed}</p>
        <p>{campaign.premise}</p>
        <h3>Difficulty</h3>
        <DifficultyPicker />
        <p className="note">
          {difficulties.get(difficulty).description} Each mission pays {pay.toLocaleString('en')} credits.
        </p>
        {replaces && <p className="warning">You have a career here. A new one takes over its automatic save; copies you saved yourself are kept.</p>}
        {endings.length > 0 && <p className="note">Endings seen: {endings.length} of 6.</p>}
      </div>
      <footer>
        <button onClick={onBack}>Back</button>
        <button className="primary" autoFocus onClick={() => void begin(chosen, difficulty).then(onCareer)}>
          Begin
        </button>
      </footer>
    </div>
  );
}

function Saves({ onCareer, onBack }: { onCareer(): void; onBack(): void }) {
  const { saves, resume, remove } = useCareer();
  const [doomed, setDoomed] = useState<string | null>(null);
  return (
    <div className="menu wide">
      <h2>Saved games</h2>
      <ul className="saves">
        {saves.map((save) => (
          <li key={save.key}>
            <button
              onClick={() => {
                resume(save);
                onCareer();
              }}
            >
              <b>{campaigns.get(save.career.campaign).title}</b>
              <small>
                {pilotLine(save)}. {save.kind === 'auto' ? 'Automatic' : 'Saved copy'}, {new Date(save.savedAt).toLocaleString()}
              </small>
            </button>
            <button className="small" onClick={() => (doomed === save.key ? void remove(save) : setDoomed(save.key))} onBlur={() => setDoomed(null)}>
              {doomed === save.key ? 'Really delete' : 'Delete'}
            </button>
          </li>
        ))}
        {saves.length === 0 && <li>No saved games.</li>}
      </ul>
      <button onClick={onBack}>Back</button>
    </div>
  );
}

/** The two activities that need no career. */
const TABS = ['ambush-belt', 'inner-approach'].map((id) => sectors.get(id));

function Instant({ game, onBack }: { game: FlightGame; onBack(): void }) {
  const { sector: selected, difficulty } = usePreferences((s) => s.prefs);
  const set = usePreferences((s) => s.set);
  const sector = TABS.find((t) => t.id === selected) ?? TABS[0]!;
  return (
    <>
      <div className="menu">
        <div className="tabs" role="group" aria-label="Activity">
          {TABS.map((t) => (
            <button key={t.id} aria-pressed={t === sector} onClick={() => set({ sector: t.id })}>
              {t.encounter ? 'Dogfight' : 'Time trial'}
            </button>
          ))}
        </div>
        {sector.encounter ? <Fight sector={sector} /> : <Trial sector={sector} />}
        <button className="primary" autoFocus onClick={() => void game.launch(instantAction(sector.id, difficulty))}>
          {sector.encounter ? 'Fight' : 'Fly'}
        </button>
        <button onClick={onBack}>Back</button>
      </div>
      <Keys actions={sector.encounter ? [...WEAPON_KEYS, ...FLIGHT_KEYS] : FLIGHT_KEYS} />
    </>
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
  ['View', ['toggleView']],
];
const WING_KEYS: readonly KeyHelp[] = [
  ['Ship system', ['targetPart']],
  ['Attack my target', ['orderAttack']],
  ['Cover me', ['orderDefend']],
  ['Fight at will', ['orderEngage']],
  ['Report', ['orderReport']],
  ['Go home', ['orderWithdraw']],
];
export const MISSION_KEYS: readonly KeyHelp[] = [...WEAPON_KEYS, ...FLIGHT_KEYS, ...WING_KEYS];

export function Keys({ actions }: { actions: readonly KeyHelp[] }) {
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
