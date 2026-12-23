import { sectors, ships } from '@/data/registry';
import type { MissionDef } from '@/data/story';

/** The sector from above: what is known before launch. */
export function TacticalMap({ mission }: { mission: MissionDef }) {
  const sector = sectors.get(mission.sector);
  // Close enough to see the detail, far enough to see everything known
  const spots = [
    mission.start.at,
    ...mission.units.filter((u) => !u.when).flatMap((u) => (Array.isArray(u.at) ? [u.at] : [])),
    ...mission.objectives.flatMap((o) => (o.kind === 'reach' && !o.when ? [o.at] : [])),
  ];
  const r = Math.min(sector.boundary, Math.max(1500, ...spots.flatMap((p) => [Math.abs(p[2]), Math.abs(p[0]) / 1.6])) * 1.18);
  const unit = r / 100;
  const known = mission.units.filter((u) => !u.when && Array.isArray(u.at));
  // Names that would land on each other go one below the other
  const taken: Array<[number, number]> = [];
  const lower = (x: number, z: number): number => {
    let at = z;
    while (taken.some(([a, b]) => Math.abs(a - x) < unit * 62 && Math.abs(b - at) < unit * 10)) at += unit * 10;
    taken.push([x, at]);
    return at;
  };
  const goals = mission.objectives.filter((o) => o.kind === 'reach' && !o.optional && !o.when);
  const [sx, , sz] = mission.start.at;
  const yaw = (mission.start.yawDeg * Math.PI) / 180;
  return (
    <svg className="map" viewBox={`${-r * 1.9} ${-r} ${r * 3.8} ${r * 2}`} role="img" aria-label="Sector map">
      {[1000, 2000, 3000, 4000].map((k) => (
        <circle key={k} r={k} className="ring" strokeWidth={unit * 0.8} />
      ))}
      {sector.belts.map((b, i) => (
        <circle key={i} cx={b.center[0]} cy={b.center[2]} r={(b.inner + b.outer) / 2} className="belt" strokeWidth={Math.max(unit * 4, b.outer - b.inner)} />
      ))}
      {known.map((u) => {
        const [x, , z] = u.at as [number, number, number];
        const def = ships.get(u.ship);
        const size = unit * (def.lengthMeters > 60 ? 7 : 4.5);
        const path = u.order.kind === 'sail' ? [[x, 0, z], ...u.order.path] : [];
        return (
          <g key={u.id} className={`team-${u.team}`}>
            {path.length > 1 && <polyline points={path.map((p) => `${p[0]},${p[2]}`).join(' ')} fill="none" strokeWidth={unit * 1.2} strokeDasharray={`${unit * 4} ${unit * 3}`} />}
            <path d={`M${x} ${z - size}L${x + size} ${z}L${x} ${z + size}L${x - size} ${z}Z`} stroke="none" />
            {!u.wing && (
              <text x={x + size * 1.4} y={lower(x, z) + unit * 3} fontSize={unit * 10}>
                {u.name ?? def.name}
              </text>
            )}
          </g>
        );
      })}
      {goals.map((o) => o.kind === 'reach' && <circle key={o.id} cx={o.at[0]} cy={o.at[2]} r={unit * 6} className="goal" strokeWidth={unit * 1.6} />)}
      <path d={`M0 ${-unit * 9}L${unit * 6} ${unit * 7}L0 ${unit * 3}L${-unit * 6} ${unit * 7}Z`} transform={`translate(${sx} ${sz}) rotate(${(-yaw * 180) / Math.PI})`} className="you" strokeWidth={unit} />
    </svg>
  );
}
