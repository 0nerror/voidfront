import { characters } from '@/data/registry';
import { useFlight } from '@/stores/flightStore';
import { Portrait } from '@/ui/common/Portrait';

/** The radio: whoever is speaking, and what they are saying. The voice decides how long it stays. */
export function Comms() {
  const line = useFlight((s) => s.line);
  if (!line) return null;
  const known = characters.has(line.who);
  return (
    <div className={known || line.name === 'Reserve' ? 'comms' : 'comms intercepted'} key={line.id} role="log">
      {known && <Portrait who={line.who} size={76} />}
      <p>
        <b>{known ? characters.get(line.who).callsign : line.name}</b>
        {line.text}
      </p>
    </div>
  );
}
