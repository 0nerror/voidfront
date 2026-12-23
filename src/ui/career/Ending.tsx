import { useState } from 'react';
import { endings } from '@/data/registry';
import { meets } from '@/game/career/career';
import { useCareer } from '@/stores/careerStore';

/** The last pages, one panel at a time, with whatever the pilot's choices add. */
export function Ending({ onDone }: { onDone(): void }) {
  const career = useCareer((s) => s.career)!;
  const profile = useCareer((s) => s.profile);
  const ending = endings.get(career.ending!);
  const pages = [...ending.pages, ...ending.epilogues.filter((e) => meets(career, profile, e.requires)).map((e) => e.text)];
  const [page, setPage] = useState(0);
  const last = page >= pages.length - 1;
  return (
    <div className="ending" role="dialog" aria-label="Ending">
      <h2>{ending.title}</h2>
      <p key={page} className="caption">
        {pages[page]}
      </p>
      <footer>
        <span>
          {page + 1} of {pages.length}
        </span>
        <button className="primary" autoFocus onClick={() => (last ? onDone() : setPage(page + 1))}>
          {last ? 'The end' : 'Next'}
        </button>
      </footer>
    </div>
  );
}
