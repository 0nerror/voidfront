import { useEffect, useState } from 'react';
import { campaigns, missions, ships } from '@/data/registry';
import { activeShip, missionState, rankOf, type Career } from '@/game/career/career';
import { fit } from '@/game/career/fitting';
import type { FlightGame } from '@/game/flight/FlightGame';
import { useCareer } from '@/stores/careerStore';
import { Briefing } from './Briefing';
import { Decision } from './Decision';
import { Database } from './Database';
import { HangarTab } from './HangarTab';
import { Squad } from './Squad';

const TABS = ['Missions', 'Hangar', 'Squadron', 'Database'] as const;
type Tab = (typeof TABS)[number];

export function ReadyRoom({ game, onOptions, onTitle, onEnding }: { game: FlightGame; onOptions(): void; onTitle(): void; onEnding(): void }) {
  const career = useCareer((s) => s.career)!;
  const trouble = useCareer((s) => s.trouble);
  const keepCopy = useCareer((s) => s.keepCopy);
  const [tab, setTab] = useState<Tab>('Missions');
  const [mission, setMission] = useState<string | null>(null);
  const [kept, setKept] = useState(false);
  const campaign = campaigns.get(career.campaign);
  const rank = rankOf(career);
  const owned = activeShip(career);
  // The bay always shows the ship being flown, unless the database has borrowed it
  useEffect(() => {
    if (tab !== 'Database') void game.display(fit(ships.get(owned.ship), owned.loadout).ship);
  }, [game, owned.ship, owned.loadout, tab]);

  const pick = (next: Tab) => {
    setMission(null);
    setTab(next);
  };
  return (
    <div className="room">
      <header className="roombar">
        <div>
          <h1>{campaign.title}</h1>
          <p>
            {rank.name}
            {rank.next !== null && <span>, {rank.next - career.merit} merit to promotion</span>}
          </p>
        </div>
        <strong className="purse">{career.credits.toLocaleString('en')} cr</strong>
        <nav aria-label="Ready room">
          {TABS.map((t) => (
            <button key={t} aria-pressed={t === tab} onClick={() => pick(t)}>
              {t}
            </button>
          ))}
        </nav>
        <div className="roomtools">
          <button
            onClick={() => {
              void keepCopy().then(() => setKept(true));
              setTimeout(() => setKept(false), 2200);
            }}
          >
            {kept ? 'Saved' : 'Save a copy'}
          </button>
          <button onClick={onOptions}>Options</button>
          <button onClick={onTitle}>Title</button>
        </div>
      </header>
      {trouble && <p className="warning roomwarn">{trouble}</p>}
      {tab === 'Missions' && (mission ? <Briefing game={game} mission={missions.get(mission)} onBack={() => setMission(null)} /> : <Board game={game} career={career} onPick={setMission} onEnding={onEnding} />)}
      {tab === 'Hangar' && <HangarTab game={game} />}
      {tab === 'Squadron' && <Squad career={career} />}
      {tab === 'Database' && <Database game={game} />}
    </div>
  );
}

/** Every mission of the campaign, act by act. */
function Board({ game, career, onPick, onEnding }: { game: FlightGame; career: Career; onPick(id: string): void; onEnding(): void }) {
  // A question left unanswered when the page was closed is asked again here
  const [asked] = useState(career.undecided);
  const [ending] = useState(career.ending);
  const profile = useCareer((s) => s.profile);
  const campaign = campaigns.get(career.campaign);
  const list = campaign.missions.map((id) => missions.get(id));
  return (
    <section className="slab board">
      {asked && <Decision game={game} mission={missions.get(asked)} />}
      {asked && career.ending && !ending && (
        <button className="primary" onClick={onEnding}>
          See what came of it
        </button>
      )}
      {campaign.acts.map((title, i) => {
        const act = list.filter((m) => m.act === i + 1);
        const known = act.filter((m) => missionState(career, profile, m) !== 'locked');
        if (known.length === 0) return null;
        return (
          <div key={title}>
            <h2>{title}</h2>
            <ul>
              {known.map((m) => {
                const won = career.won[m.id];
                return (
                  <li key={m.id}>
                    <button className={won ? 'flown' : 'primary'} onClick={() => onPick(m.id)}>
                      <b>{m.title}</b>
                      <span>
                        {m.type.replaceAll('-', ' ')}, {m.location}
                      </span>
                      {won ? <em className={`medal-${won.medal}`}>{won.medal}</em> : <em>{'◆'.repeat(m.threat)}</em>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      {career.ending && <p className="note">This campaign has ended. You can still fly its missions again, for half pay.</p>}
      {!career.ending && Object.keys(career.won).length === 0 && campaign.prologue.map((p) => <p key={p}>{p}</p>)}
    </section>
  );
}
