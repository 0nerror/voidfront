import type { ShipDef } from '@/data/schemas';

const DEG = 180 / Math.PI;

interface Stat {
  label: string;
  value(s: ShipDef): number;
  /** A full bar. */
  full: number;
  show(n: number): string;
}

const whole = (n: number): string => Math.round(n).toLocaleString('en');
const STATS: readonly Stat[] = [
  { label: 'Speed', value: (s) => s.flight.maxSpeed, full: 260, show: (n) => `${whole(n)} m/s` },
  { label: 'Acceleration', value: (s) => s.flight.mainThrust / s.flight.mass, full: 160, show: (n) => `${whole(n)} m/s²` },
  { label: 'Turn', value: (s) => Math.min(s.flight.turnRateDeg[0], ((s.flight.torque[0] / s.flight.rotationalInertia[0]) * DEG) / 2), full: 130, show: (n) => `${whole(n)}°/s` },
  { label: 'Shield', value: (s) => s.durability.shield, full: 420, show: whole },
  { label: 'Hull', value: (s) => s.durability.hull, full: 560, show: whole },
  { label: 'Energy', value: (s) => s.weapons?.recharge ?? 0, full: 60, show: (n) => `${whole(n)}/s` },
  { label: 'Radar', value: (s) => s.radar, full: 9000, show: (n) => `${(n / 1000).toFixed(1)} km` },
];

/** Bars for a fighter, with the change from another ship or fit marked on them. */
export function ShipStats({ ship, before }: { ship: ShipDef; before?: ShipDef | undefined }) {
  return (
    <dl className="shipstats">
      {STATS.map((s) => {
        const now = s.value(ship);
        const was = before ? s.value(before) : now;
        const change = was === 0 ? 0 : now / was - 1;
        const better = Math.abs(change) < 0.005 ? '' : change > 0 ? 'up' : 'down';
        return (
          <div key={s.label}>
            <dt>{s.label}</dt>
            <dd className={better}>{s.show(now)}</dd>
            <i>
              <i style={{ width: `${Math.min(100, (Math.min(now, was) / s.full) * 100)}%` }} />
              {better && <i className={better} style={{ width: `${(Math.min(Math.abs(now - was), s.full) / s.full) * 100}%` }} />}
            </i>
          </div>
        );
      })}
    </dl>
  );
}
