import { characters } from '@/data/registry';
import type { Career } from '@/game/career/career';
import { Portrait } from '@/ui/common/Portrait';

/** A conversation, as a column of comic balloons. The dead have no more to say. */
export function Lines({ lines, career }: { lines: ReadonlyArray<{ who: string; text: string }>; career: Career }) {
  return (
    <ol className="lines">
      {lines
        .filter((l) => career.people[l.who]?.status !== 'dead')
        .map((l, i) => {
          const known = characters.has(l.who);
          return (
            <li key={i}>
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
