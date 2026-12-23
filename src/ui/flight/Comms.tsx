import { useEffect } from 'react';
import { characters } from '@/data/registry';
import { useFlight } from '@/stores/flightStore';
import { Portrait } from '@/ui/common/Portrait';

/** Seconds a line stays: time to read it while flying. */
const readingTime = (text: string): number => Math.max(2.6, 1.4 + text.length * 0.05);

/** The radio: whoever spoke, and what they said, one line at a time. */
export function Comms() {
  const line = useFlight((s) => s.comms[0]);
  const busy = useFlight((s) => s.comms.length > 2);
  const live = useFlight((s) => s.phase === 'flying');
  useEffect(() => {
    if (!line || !live) return;
    const timer = setTimeout(() => useFlight.setState((s) => ({ comms: s.comms.slice(1) })), readingTime(line.text) * (busy ? 700 : 1000));
    return () => clearTimeout(timer);
  }, [line, live, busy]);
  if (!line) return null;
  const known = characters.has(line.who);
  return (
    <div className="comms" key={line.id} role="log">
      {known && <Portrait who={line.who} size={76} />}
      <p>
        <b>{known ? characters.get(line.who).callsign : line.who || 'Reserve'}</b>
        {line.text}
      </p>
    </div>
  );
}
