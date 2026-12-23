import { useState } from 'react';
import type { MissionDef } from '@/data/story';
import { meets } from '@/game/career/career';
import type { FlightGame } from '@/game/flight/FlightGame';
import { useCareer } from '@/stores/careerStore';
import { Lines } from './Lines';

/** The question a mission ends on, and what people say to the answer. */
export function Decision({ game, mission }: { game: FlightGame; mission: MissionDef }) {
  const { career, profile, choose } = useCareer();
  const [answered, setAnswered] = useState<string | null>(null);
  if (!career || !mission.choice) return null;
  const option = mission.choice.options.find((o) => o.id === answered);
  if (option) return <Lines game={game} mission={mission.id} lines={option.reply} career={career} />;
  if (career.undecided !== mission.id) return null;
  return (
    <div className="choice">
      <p>{mission.choice.prompt}</p>
      {mission.choice.options.filter((o) => meets(career, profile, o.requires)).map((o) => (
        <button
          key={o.id}
          onClick={() => {
            setAnswered(o.id);
            void choose(o.id);
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
