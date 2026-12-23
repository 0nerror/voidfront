import { useEffect, useState } from 'react';
import { campaigns, characters, factions, lore, ships, weapons } from '@/data/registry';
import type { ShipDef } from '@/data/schemas';
import type { LoreDef } from '@/data/story';
import { evidenceOf, meets } from '@/game/career/career';
import type { FlightGame } from '@/game/flight/FlightGame';
import { useCareer } from '@/stores/careerStore';
import { Portrait } from '@/ui/common/Portrait';
import { className } from './HangarTab';
import { ShipStats } from './ShipStats';

const TOPICS = ['Ships', 'People', 'Archive'] as const;
type Topic = (typeof TOPICS)[number];
const LORE_TOPICS: readonly LoreDef['topic'][] = ['Factions', 'The Gate', 'Aetherium', 'Places', 'History'];
/** The builders are not on any chart until something has been learned about them. */
const secret = (faction: string, evidence: readonly string[]): boolean => faction === 'ancient' && evidence.length === 0;
const FLEET = ships.all().filter((s) => s.class !== 'object').sort((a, b) => a.faction.localeCompare(b.faction) || a.lengthMeters - b.lengthMeters);

export function Database({ game, onClose }: { game: FlightGame; onClose?(): void }) {
  const [topic, setTopic] = useState<Topic>('Ships');
  return (
    <section className="slab database">
      {onClose && (
        <header>
          <h2>Database</h2>
          <button onClick={onClose}>Back</button>
        </header>
      )}
      <div className="tabs" role="group" aria-label="Topic">
        {TOPICS.map((t) => (
          <button key={t} aria-pressed={t === topic} onClick={() => setTopic(t)}>
            {t}
          </button>
        ))}
      </div>
      {topic === 'Ships' && <Fleet game={game} />}
      {topic === 'People' && <People />}
      {topic === 'Archive' && <Archive />}
    </section>
  );
}

function Fleet({ game }: { game: FlightGame }) {
  const { career, profile } = useCareer();
  const evidence = evidenceOf(career, profile);
  const [house, setHouse] = useState(() => (career ? campaigns.get(career.campaign).faction : 'terran'));
  const list = FLEET.filter((s) => s.faction === house);
  const [chosen, setChosen] = useState<ShipDef>(list[0]!);
  useEffect(() => void game.display(chosen), [game, chosen]);
  return (
    <>
      <div className="picks">
        {factions.all().filter((f) => FLEET.some((s) => s.faction === f.id) && !secret(f.id, evidence)).map((f) => (
          <button
            key={f.id}
            aria-pressed={f.id === house}
            onClick={() => {
              setHouse(f.id);
              setChosen(FLEET.find((s) => s.faction === f.id)!);
            }}
          >
            {f.name}
          </button>
        ))}
      </div>
      <div className="picks">
        {list.map((s) => (
          <button key={s.id} aria-pressed={s === chosen} onClick={() => setChosen(s)}>
            {s.name}
          </button>
        ))}
      </div>
      <h2>{chosen.name}</h2>
      <p className="role">
        {className(chosen)}, {Math.round(chosen.lengthMeters)} m
      </p>
      <p>{chosen.description}</p>
      {chosen.capital ? (
        <p className="note">
          Hull {chosen.durability.hull.toLocaleString('en')}, shields {chosen.durability.shield.toLocaleString('en')}.
          {chosen.capital.turrets.length > 0 && ` Turrets: ${chosen.capital.turrets.map((t) => weapons.get(t.weapon).name.toLowerCase()).join(', ')}.`}
        </p>
      ) : (
        <ShipStats ship={chosen} />
      )}
    </>
  );
}

function People() {
  const { career, profile } = useCareer();
  const evidence = evidenceOf(career, profile);
  const list = characters.all().filter((c) => !secret(c.faction, evidence));
  return (
    <ul className="people">
      {list.sort((a, b) => a.faction.localeCompare(b.faction)).map((c) => (
        <li key={c.id}>
          <Portrait who={c.id} size={72} />
          <div>
            <h3>{c.name}</h3>
            <p className="role">
              “{c.callsign}”, {factions.get(c.faction).name}
            </p>
            <p>{c.bio}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Archive() {
  const { career, profile } = useCareer();
  const evidence = evidenceOf(career, profile);
  const open = (l: LoreDef): boolean => {
    const c = l.requires;
    if (!c) return true;
    if (career && meets(career, profile, c)) return true;
    // Evidence belongs to the player, not to any one pilot
    return c.flags.length > 0 && c.flags.every((f) => evidence.includes(f)) && evidence.length >= c.evidence;
  };
  const hidden = lore.all().filter((l) => !open(l)).length;
  return (
    <>
      {LORE_TOPICS.map((t) => {
        const list = lore.all().filter((l) => l.topic === t && open(l));
        return list.length === 0 ? null : (
          <div key={t}>
            <h3>{t}</h3>
            {list.map((l) => (
              <details key={l.id}>
                <summary>{l.title}</summary>
                {l.text.map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </details>
            ))}
          </div>
        );
      })}
      {hidden > 0 && <p className="note">{hidden} more {hidden === 1 ? 'entry' : 'entries'} to find. Some can only be learned from the other side of the war.</p>}
    </>
  );
}
