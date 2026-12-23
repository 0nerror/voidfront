import { useEffect } from 'react';
import type { FlightNotice } from '@/game/flight/FlightGame';
import { useFlight } from '@/stores/flightStore';
import { formatTime } from '@/ui/format';

/** How long each message stays. A lost ship stays until something replaces it. */
const SECONDS: Record<FlightNotice['kind'], number> = { finish: 9, wave: 3, title: 4.5, resupply: 3, deck: 4, recalled: 4, destroyed: Infinity };

export function Notice({ notice }: { notice: FlightNotice | null }) {
  useEffect(() => {
    if (!notice || !Number.isFinite(SECONDS[notice.kind])) return;
    const timer = setTimeout(() => useFlight.setState({ notice: null }), SECONDS[notice.kind] * 1000);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice) return null;
  switch (notice.kind) {
    case 'destroyed':
      return <Card className="notice-bad" title="Ship lost" />;
    case 'recalled':
      return <Card title="Turned back" lines={['You left the sector.']} />;
    case 'resupply':
      return <Card className="notice-brief" title={notice.from ?? 'Wave clear'} lines={['Rearmed, shields up, hull patched.']} />;
    case 'deck':
      return <Card className="notice-brief" title="Missiles spent" lines={[`Keep close to ${notice.ship.replace(/^(The )?/, 'the ')} to rearm.`]} />;
    case 'title':
      return <Card className="notice-title" title={notice.title} lines={[notice.place]} />;
    case 'wave':
      return (
        <Card
          className="notice-brief notice-bad"
          title={`Wave ${notice.wave}`}
          lines={[notice.count === 1 ? 'One Falx interceptor.' : `${notice.count} Falx interceptors, in formation.`]}
        />
      );
    case 'finish':
      return (
        <Card
          className={`medal-${notice.medal ?? 'none'}`}
          title={formatTime(notice.time)}
          lines={[
            `${notice.medal ? `${notice.medal[0]!.toUpperCase()}${notice.medal.slice(1)} medal` : 'No medal'}${notice.record ? '. New best.' : ''}`,
            'Fly through gate 1 again for another run.',
          ]}
        />
      );
  }
}

function Card({ title, lines = [], className = '' }: { title: string; lines?: string[]; className?: string }) {
  return (
    <div className={`notice ${className}`} role="status">
      <h2>{title}</h2>
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}
