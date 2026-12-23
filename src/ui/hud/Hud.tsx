import { useEffect, useRef } from 'react';
import type { FlightGame } from '@/game/flight/FlightGame';
import { MAX_BRACKETS, MAX_FRIENDS, MAX_GOALS, type ContactKind, type HudFrame, type HudMark } from '@/game/flight/HudFrame';
import { formatDelta, formatTime } from '@/ui/format';

/** Nearer than this the ring itself is easier to see than a marker over it. */
const CLOSE_GATE = 160;

const SCOPE_COLORS: Record<ContactKind, string> = { hostile: '#ff7a5c', target: '#ff3d2a', missile: '#ffe14a', gate: '#ffb020', friend: '#5fd0ff' };

/**
 * Flight instruments. React mounts this once; after that `paint` writes to the elements
 * directly each frame, so the game never waits on a render and React never sees 60 Hz state.
 */
export function Hud({ game }: { game: FlightGame }) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const paint = createPainter(root.current!);
    game.onFrame = paint;
    paint(game.hud);
    return () => {
      game.onFrame = null;
    };
  }, [game]);

  return (
    <div className="hud" ref={root} aria-hidden="true">
      <Mark name="nose">
        <path d="M-22 0H-9M9 0H22M0 -22V-9M0 9V14" />
        <circle r="1.6" className="fill" />
      </Mark>
      <Mark name="drift">
        <circle r="7" />
        <path d="M-15 0H-7M7 0H15M0 -14V-7" />
      </Mark>
      <Mark name="stick">
        <circle r="5" className="fill" />
      </Mark>
      <Mark name="gate">
        <path d="M-17 -8V-17H-8M8 -17H17V-8M17 8V17H8M-8 17H-17V8" className="box" />
        <path d="M0 -24L11 -7L0 -12L-11 -7Z" className="arrow fill" />
      </Mark>
      <output className="gate-distance" data-hud="distance" />
      {Array.from({ length: MAX_BRACKETS }, (_, i) => (
        <Mark key={i} name={`other-${i}`} className="mark-other">
          <path d="M-9 -4V-9H-4M4 -9H9V-4M9 4V9H4M-4 9H-9V4" className="box" />
          <path d="M0 -13L6 -3L0 -6L-6 -3Z" className="arrow fill" />
        </Mark>
      ))}
      {Array.from({ length: MAX_FRIENDS }, (_, i) => (
        <Mark key={i} name={`friend-${i}`} className="mark-friend">
          <path d="M-8 5L0 -4L8 5" className="box" />
          <path d="M0 -10L5 -2L0 -5L-5 -2Z" className="arrow fill" />
        </Mark>
      ))}
      {Array.from({ length: MAX_FRIENDS }, (_, i) => (
        <span key={i} className="friend-name" data-hud={`friend-name-${i}`} />
      ))}
      <Mark name="target">
        <path d="M-20 -10V-20H-10M10 -20H20V-10M20 10V20H10M-10 20H-20V10" className="box" />
        <circle r="28" className="lock" pathLength="1" />
        <path d="M0 -26L13 -7L0 -13L-13 -7Z" className="arrow fill" />
      </Mark>
      <div className="target-tag" data-hud="target-tag">
        <b data-hud="target-name" />
        <span data-hud="target-distance" />
        <i className="bar-shield"><i data-hud="target-shield" /></i>
        <i className="bar-hull"><i data-hud="target-hull" /></i>
      </div>
      <Mark name="lead">
        <circle r="9" />
        <circle r="2" className="fill" />
      </Mark>
      <Mark name="hit">
        <path d="M-15 -15L-7 -7M15 -15L7 -7M-15 15L-7 7M15 15L7 7" />
      </Mark>
      <div className="wound" data-hud="wound" />

      <div className="clock">
        <b data-hud="time">0:00.00</b>
        <span data-hud="gates" />
        <i data-hud="delta" />
      </div>
      <ul className="objectives" data-hud="objectives">
        {Array.from({ length: MAX_GOALS }, (_, i) => (
          <li key={i} data-hud={`goal-${i}`}>
            <span data-hud={`goal-text-${i}`} />
            <b data-hud={`goal-detail-${i}`} />
          </li>
        ))}
      </ul>
      <p className="alert" data-hud="alert" />

      <div className="gauge gauge-speed">
        <b data-hud="speed">0</b>
        <span>m/s</span>
        <Meter name="throttle" label="Throttle" />
        <Meter name="boost" label="Boost" />
      </div>
      <canvas className="scope" data-hud="scope" width={240} height={240} />
      <div className="gauge gauge-hull">
        <p className="arms">
          <b data-hud="missile" />
          <span data-hud="lock" />
          <span data-hud="flares" />
        </p>
        <Meter name="energy" label="Guns" />
        <Meter name="shield" label="Shield" />
        <Meter name="hull" label="Hull" />
      </div>
    </div>
  );
}

function Mark({ name, className = `mark-${name}`, children }: { name: string; className?: string; children: React.ReactNode }) {
  return (
    <svg className={`mark ${className}`} data-mark={name} viewBox="-32 -32 64 64">
      <g className="ink">{children}</g>
      <g className="line">{children}</g>
    </svg>
  );
}

function Meter({ name, label }: { name: string; label: string }) {
  return (
    <div className={`meter meter-${name}`} data-hud={`${name}-box`}>
      <span>{label}</span>
      <div>
        <i data-hud={name} />
      </div>
    </div>
  );
}

const metres = (m: number): string => (m >= 1995 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`);

function createPainter(root: HTMLElement): (hud: HudFrame) => void {
  const find = (name: string) => root.querySelector<HTMLElement>(`[data-hud="${name}"]`)!;
  const mark = (name: string) => root.querySelector<SVGElement>(`[data-mark="${name}"]`)!;
  const el = {
    speed: find('speed'), time: find('time'), gates: find('gates'), delta: find('delta'), alert: find('alert'), distance: find('distance'),
    throttle: find('throttle'), boost: find('boost'), shield: find('shield'), hull: find('hull'), boostBox: find('boost-box'),
    nose: mark('nose'), drift: mark('drift'), stick: mark('stick'), gate: mark('gate'),
    target: mark('target'), lead: mark('lead'), hit: mark('hit'), others: Array.from({ length: MAX_BRACKETS }, (_, i) => mark(`other-${i}`)),
    tag: find('target-tag'), targetName: find('target-name'), targetDistance: find('target-distance'), targetShield: find('target-shield'), targetHull: find('target-hull'),
    energy: find('energy'), missile: find('missile'), lock: find('lock'), flares: find('flares'), wound: find('wound'), clock: root.querySelector<HTMLElement>('.clock')!, objectives: find('objectives'),
    friends: Array.from({ length: MAX_FRIENDS }, (_, i) => ({ mark: mark(`friend-${i}`), name: find(`friend-name-${i}`) })),
    goals: Array.from({ length: MAX_GOALS }, (_, i) => ({ row: find(`goal-${i}`), text: find(`goal-text-${i}`), detail: find(`goal-detail-${i}`) })),
  };
  const scope = createScope(root.querySelector('canvas')!);
  /** Flashes that decay on their own. The game counts events; the HUD only notices the count move. */
  const flash = { hits: 0, kills: 0, wounds: 0, hit: 0, wound: 0, killed: false, at: performance.now() };
  const last = new Map<Element, string>();
  /** Touch the page only when the text changes. */
  const text = (node: HTMLElement, value: string): void => {
    if (last.get(node) === value) return;
    last.set(node, value);
    node.textContent = value;
  };
  const fill = (node: HTMLElement, v: number): void => {
    node.style.transform = `scaleX(${Math.max(0, Math.min(1, v)).toFixed(3)})`;
  };
  const move = (node: HTMLElement | SVGElement, m: HudMark, shown = true): void => {
    node.style.transform = `translate(${(m.x * root.clientWidth).toFixed(1)}px, ${(m.y * root.clientHeight).toFixed(1)}px)`;
    node.style.opacity = shown ? '1' : '0';
  };
  const point = (node: SVGElement, m: HudMark, shown: boolean): void => {
    move(node, m, shown);
    node.classList.toggle('off', !m.onScreen);
    node.style.setProperty('--turn', `${m.angle}rad`);
  };

  return (hud) => {
    const { course } = hud;
    const now = performance.now();
    const passed = (now - flash.at) / 1000;
    flash.at = now;
    flash.hit = hud.hits > flash.hits || hud.kills > flash.kills ? 1 : Math.max(0, flash.hit - passed * (flash.killed ? 1.8 : 6));
    if (hud.kills > flash.kills) flash.killed = true;
    else if (flash.hit === 0) flash.killed = false;
    flash.wound = hud.wounds > flash.wounds ? 1 : Math.max(0, flash.wound - passed * 2.6);
    flash.hits = hud.hits;
    flash.kills = hud.kills;
    flash.wounds = hud.wounds;

    const marked = (course.shown || hud.waypoint) && hud.alive && (!hud.gate.onScreen || hud.gateDistance > CLOSE_GATE);
    text(el.speed, String(Math.round(hud.speed)));
    fill(el.throttle, hud.throttle);
    fill(el.boost, hud.boost);
    fill(el.shield, hud.shield);
    fill(el.hull, hud.hull);
    el.boostBox.classList.toggle('active', hud.boosting);

    move(el.nose, hud.nose, hud.alive && hud.nose.onScreen);
    move(el.drift, hud.drift, hud.alive && hud.drift.onScreen && hud.speed > 12);
    point(el.gate, hud.gate, marked);
    move(el.distance, hud.gate, marked);
    text(el.distance, metres(hud.gateDistance));
    const reach = Math.min(root.clientWidth, root.clientHeight) * 0.2;
    el.stick.style.transform = `translate(${(root.clientWidth / 2 + hud.stick.x * reach).toFixed(1)}px, ${(root.clientHeight / 2 - hud.stick.y * reach).toFixed(1)}px)`;
    el.stick.style.opacity = hud.stick.shown && hud.alive ? '1' : '0';

    const { target, fight, arms } = hud;
    const aiming = target.shown && hud.alive;
    point(el.target, target.mark, aiming);
    el.target.style.setProperty('--lock', target.lock.toFixed(3));
    el.target.classList.toggle('locked', target.lock >= 1);
    move(el.tag, target.mark, aiming);
    el.tag.classList.toggle('off', !target.mark.onScreen);
    text(el.targetName, target.name);
    text(el.targetDistance, metres(target.distance));
    fill(el.targetShield, target.shield);
    fill(el.targetHull, target.hull);
    move(el.lead, hud.lead.mark, aiming && hud.lead.shown && hud.lead.mark.onScreen);
    el.lead.classList.toggle('hot', hud.lead.hot);
    el.others.forEach((node, i) => point(node, hud.others[i]!, hud.alive && i < hud.brackets));
    el.friends.forEach(({ mark: node, name }, i) => {
      const f = hud.friends[i]!;
      const shown = hud.alive && i < hud.allies;
      point(node, f.mark, shown);
      move(name, f.mark, shown && f.mark.onScreen);
      text(name, f.name);
    });
    el.goals.forEach(({ row, text: label, detail }, i) => {
      const o = hud.objectives[i]!;
      const shown = i < hud.goals;
      row.hidden = !shown;
      if (!shown) return;
      row.className = `${o.state}${o.optional ? ' optional' : ''}`;
      text(label, o.text);
      text(detail, o.detail);
    });
    move(el.hit, hud.nose);
    el.hit.style.opacity = String(flash.hit);
    el.hit.classList.toggle('kill', flash.killed);
    el.wound.style.opacity = String(flash.wound * 0.55);
    scope(hud);

    fill(el.energy, arms.energy);
    text(el.missile, `${arms.name} ${arms.ammo}`);
    text(el.lock, !arms.seeking ? '' : arms.ammo === 0 ? 'Empty' : target.lock >= 1 ? 'Locked' : target.lock > 0 ? 'Locking' : 'No lock');
    text(el.flares, `Flares ${arms.decoys}`);

    el.clock.hidden = hud.mission;
    if (fight.shown) {
      text(el.time, formatTime(fight.time));
      text(el.gates, fight.wave === 0 ? 'Contacts inbound' : `Wave ${fight.wave} of ${fight.waves}, ${fight.left === 0 ? 'clear' : `${fight.left} left`}`);
      text(el.delta, '');
    } else {
      text(el.time, formatTime(course.elapsed));
      text(el.gates, course.state === 'running' ? `Gate ${course.next + 1} of ${course.total}` : 'Fly through gate 1 to start the clock');
      const { delta } = course;
      text(el.delta, delta === null ? '' : formatDelta(delta));
      el.delta.classList.toggle('ahead', delta !== null && delta < 0);
    }
    const missile = hud.missiles.incoming > 0 && hud.alive;
    text(
      el.alert,
      hud.adrift ? 'Mouse outside the view. Click here to steer.' : missile ? `Missile, ${Math.round(hud.missiles.nearest / 10) * 10} m` : hud.outOfBounds ? 'Leaving the sector. Turn back.' : hud.disrupted ? 'Systems down' : hud.gliding ? 'Gliding' : '',
    );
    el.alert.classList.toggle('danger', hud.adrift || missile || hud.outOfBounds || hud.disrupted);
  };
}

/** Round scope: dead ahead at the centre, behind at the rim. Fly the blip to the middle. */
function createScope(canvas: HTMLCanvasElement): (hud: HudFrame) => void {
  const g = canvas.getContext('2d')!;
  const c = canvas.width / 2;
  const r = c - 8;
  return (hud) => {
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.lineWidth = 6;
    g.fillStyle = 'rgb(20 18 43 / 0.82)';
    g.strokeStyle = '#070512';
    g.beginPath();
    g.arc(c, c, r, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.lineWidth = 2.5;
    g.strokeStyle = 'rgb(245 234 208 / 0.3)';
    g.beginPath();
    g.arc(c, c, r / 2, 0, Math.PI * 2);
    g.moveTo(c - 9, c);
    g.lineTo(c + 9, c);
    g.moveTo(c, c - 9);
    g.lineTo(c, c + 9);
    g.stroke();
    for (let i = 0; i < hud.blips; i++) {
      const { x, y, kind } = hud.contacts[i]!;
      const px = c + x * (r - 10);
      const py = c - y * (r - 10);
      const size = kind === 'target' ? 11 : kind === 'missile' ? 7 : kind === 'friend' ? 6 : 8;
      g.fillStyle = SCOPE_COLORS[kind];
      g.strokeStyle = '#070512';
      g.lineWidth = 4;
      g.beginPath();
      if (kind === 'missile') g.arc(px, py, size, 0, Math.PI * 2);
      else {
        g.moveTo(px, py - size);
        g.lineTo(px + size, py);
        g.lineTo(px, py + size);
        g.lineTo(px - size, py);
        g.closePath();
      }
      g.stroke();
      g.fill();
    }
  };
}
