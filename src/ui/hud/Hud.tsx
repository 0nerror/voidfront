import { useEffect, useRef } from 'react';
import type { FlightGame } from '@/game/flight/FlightGame';
import type { HudFrame, HudMark } from '@/game/flight/HudFrame';
import { formatDelta, formatTime } from '@/ui/format';

/** Nearer than this the ring itself is easier to see than a marker over it. */
const CLOSE_GATE = 160;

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

      <div className="clock">
        <b data-hud="time">0:00.00</b>
        <span data-hud="gates" />
        <i data-hud="delta" />
      </div>
      <p className="alert" data-hud="alert" />

      <div className="gauge gauge-speed">
        <b data-hud="speed">0</b>
        <span>m/s</span>
        <Meter name="throttle" label="Throttle" />
        <Meter name="boost" label="Boost" />
      </div>
      <div className="gauge gauge-hull">
        <Meter name="shield" label="Shield" />
        <Meter name="hull" label="Hull" />
      </div>
    </div>
  );
}

function Mark({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <svg className={`mark mark-${name}`} data-mark={name} viewBox="-32 -32 64 64">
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

function createPainter(root: HTMLElement): (hud: HudFrame) => void {
  const find = (name: string) => root.querySelector<HTMLElement>(`[data-hud="${name}"]`)!;
  const mark = (name: string) => root.querySelector<SVGElement>(`[data-mark="${name}"]`)!;
  const el = {
    speed: find('speed'), time: find('time'), gates: find('gates'), delta: find('delta'), alert: find('alert'), distance: find('distance'),
    throttle: find('throttle'), boost: find('boost'), shield: find('shield'), hull: find('hull'), boostBox: find('boost-box'),
    nose: mark('nose'), drift: mark('drift'), stick: mark('stick'), gate: mark('gate'),
  };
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

  return (hud) => {
    const { course } = hud;
    const marked = hud.alive && (!hud.gate.onScreen || hud.gateDistance > CLOSE_GATE);
    text(el.speed, String(Math.round(hud.speed)));
    fill(el.throttle, hud.throttle);
    fill(el.boost, hud.boost);
    fill(el.shield, hud.shield);
    fill(el.hull, hud.hull);
    el.boostBox.classList.toggle('active', hud.boosting);

    move(el.nose, hud.nose, hud.alive && hud.nose.onScreen);
    move(el.drift, hud.drift, hud.alive && hud.drift.onScreen && hud.speed > 12);
    move(el.gate, hud.gate, marked);
    el.gate.classList.toggle('off', !hud.gate.onScreen);
    el.gate.style.setProperty('--turn', `${hud.gate.angle}rad`);
    move(el.distance, hud.gate, marked);
    text(el.distance, `${Math.round(hud.gateDistance / 10) * 10} m`);
    const reach = Math.min(root.clientWidth, root.clientHeight) * 0.2;
    el.stick.style.transform = `translate(${(root.clientWidth / 2 + hud.stick.x * reach).toFixed(1)}px, ${(root.clientHeight / 2 - hud.stick.y * reach).toFixed(1)}px)`;
    el.stick.style.opacity = hud.stick.shown && hud.alive ? '1' : '0';

    text(el.time, formatTime(course.elapsed));
    text(el.gates, course.state === 'running' ? `Gate ${course.next + 1} of ${course.total}` : 'Fly through gate 1 to start the clock');
    const { delta } = course;
    text(el.delta, delta === null ? '' : formatDelta(delta));
    el.delta.classList.toggle('ahead', delta !== null && delta < 0);
    text(el.alert, hud.outOfBounds ? 'Leaving the sector. Turn back.' : hud.gliding ? 'Gliding' : '');
    el.alert.classList.toggle('danger', hud.outOfBounds);
  };
}
