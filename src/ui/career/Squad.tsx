import { campaigns, characters } from '@/data/registry';
import type { CharacterDef } from '@/data/story';
import type { Career } from '@/game/career/career';
import { Portrait } from '@/ui/common/Portrait';

const ROLE: Record<CharacterDef['role'], string> = {
  commander: 'Commander', wingman: 'Veteran wingman', hotshot: 'Hotshot', specialist: 'Technical specialist', intelligence: 'Intelligence', outsider: 'Outsider',
};

export function trustWord(n: number): string {
  return n >= 40 ? 'Would follow you anywhere' : n >= 15 ? 'Trusts you' : n > -15 ? 'Making up their mind' : n > -40 ? 'Doubts you' : 'Would rather fly with anyone else';
}

export function Squad({ career }: { career: Career }) {
  const { squad } = campaigns.get(career.campaign);
  return (
    <section className="slab squad">
      {squad.map((id) => {
        const c = characters.get(id);
        const away = career.people[id];
        return (
          <article key={id} className={away ? 'away' : ''}>
            <Portrait who={id} size={96} />
            <div>
              <h2>{c.name}</h2>
              <p className="role">
                “{c.callsign}”, {ROLE[c.role].toLowerCase()}
              </p>
              <p>{c.bio}</p>
              <p className="status">
                {away?.status === 'dead' ? 'Killed in action' : away ? `In sickbay for ${away.out} more ${away.out === 1 ? 'mission' : 'missions'}` : trustWord(career.trust[id] ?? 0)}
              </p>
            </div>
          </article>
        );
      })}
    </section>
  );
}
