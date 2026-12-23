import { useEffect, useMemo } from 'react';
import { characters } from '@/data/registry';
import type { Career } from '@/game/career/career';
import type { FlightGame } from '@/game/flight/FlightGame';
import { useFlight } from '@/stores/flightStore';
import { Portrait } from '@/ui/common/Portrait';

interface Props {
  game: FlightGame;
  /** Mission the conversation belongs to, which is where its recording is. */
  mission: string;
  lines: ReadonlyArray<{ who: string; text: string }>;
  career: Career;
}

/** A conversation, as a column of comic balloons, read aloud. The dead have no more to say. */
export function Lines({ game, mission, lines, career }: Props) {
  const gone = Object.keys(career.people).filter((who) => career.people[who]?.status === 'dead').join();
  const heard = useMemo(() => lines.filter((l) => !gone.split(',').includes(l.who)), [lines, gone]);
  const reading = useFlight((s) => s.reading);
  useEffect(() => game.audio.read(mission, heard), [game, mission, heard]);
  return (
    <ol className="lines">
      {heard.map((l, i) => {
        const known = characters.has(l.who);
        return (
          <li key={i} className={reading === l.text ? 'speaking' : ''}>
            {known && <Portrait who={l.who} size={64} />}
            <p>
              <b>{known ? characters.get(l.who).name : l.who}</b>
              {l.text}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
