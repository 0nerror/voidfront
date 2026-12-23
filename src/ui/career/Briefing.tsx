import { useEffect, useState } from 'react';
import { characters, difficulties, economies, ships } from '@/data/registry';
import type { MissionDef } from '@/data/story';
import { activeShip } from '@/game/career/career';
import { choices, missionSortie } from '@/game/career/sortie';
import type { FlightGame } from '@/game/flight/FlightGame';
import { useCareer } from '@/stores/careerStore';
import { Portrait } from '@/ui/common/Portrait';
import { MISSION_KEYS, Keys } from '@/ui/flight/Title';
import { Lines } from './Lines';
import { TacticalMap } from './TacticalMap';

export function Briefing({ game, mission, onBack }: { game: FlightGame; mission: MissionDef; onBack(): void }) {
  const career = useCareer((s) => s.career)!;
  const suitable = choices(career, mission);
  const [ship, setShip] = useState(() => suitable[0]?.id ?? 0);
  useEffect(() => {
    game.audio.briefing = true;
    return () => {
      game.audio.briefing = false;
    };
  }, [game]);
  const owned = suitable.find((s) => s.id === ship) ?? null;
  const wing = mission.units.filter((u) => u.wing && !u.when).flatMap((u) => u.pilots);
  const pay = economies.get('standard').mission[career.difficulty]! + mission.credits;
  return (
    <section className="slab briefing">
      <header>
        <h2>{mission.title}</h2>
        <p>
          {mission.type.replaceAll('-', ' ')}, {mission.location}
        </p>
      </header>
      <TacticalMap mission={mission} />
      <p>{mission.description}</p>
      <Lines game={game} mission={mission.id} lines={mission.briefing} career={career} />
      <h3>Objectives</h3>
      <ul className="goals">
        {mission.objectives
          .filter((o) => !o.when)
          .map((o) => (
            <li key={o.id} className={o.optional ? 'optional' : ''}>
              {o.text}
            </li>
          ))}
      </ul>
      <h3>Ship</h3>
      {suitable.length > 0 ? (
        <div className="picks">
          {suitable.map((s) => (
            <button key={s.id} aria-pressed={s.id === ship} onClick={() => setShip(s.id)}>
              {ships.get(s.ship).name}
              {s.id === activeShip(career).id && ' (current)'}
            </button>
          ))}
        </div>
      ) : (
        <p className="note">You own nothing suitable. You will be lent a {ships.get(mission.issue ?? activeShip(career).ship).name}.</p>
      )}
      {mission.advice && <p className="note">{mission.advice}</p>}
      {wing.length > 0 && (
        <>
          <h3>Wing</h3>
          <div className="wing">
            {wing.map((id) => (
              <figure key={id} className={career.people[id] ? 'away' : ''}>
                <Portrait who={id} size={56} />
                <figcaption>{career.people[id] ? 'Reserve' : characters.get(id).callsign}</figcaption>
              </figure>
            ))}
          </div>
        </>
      )}
      <p className="note">
        {difficulties.get(career.difficulty).name} difficulty. Pays {pay.toLocaleString('en')} credits and more for objectives and kills
        {career.won[mission.id] ? ', at half rate because you have won it before' : ''}.
      </p>
      <footer>
        <button onClick={onBack}>Back</button>
        <button className="primary" autoFocus onClick={() => void game.launch(missionSortie(career, mission, owned))}>
          Launch
        </button>
      </footer>
      <details>
        <summary>Controls</summary>
        <Keys actions={MISSION_KEYS} />
      </details>
    </section>
  );
}
