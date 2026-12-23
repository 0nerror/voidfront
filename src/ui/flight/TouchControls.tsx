import { useState } from 'react';
import type { Action } from '@/data/schemas';
import type { FlightGame } from '@/game/flight/FlightGame';

/** Shown on touch screens only, by CSS. Dragging anywhere else on the view steers. */
export function TouchControls({ game }: { game: FlightGame }) {
  const [lever, setLever] = useState(() => game.input.lever);
  const hold = (action: Action) => ({
    onPointerDown: () => game.input.setVirtual(action, true),
    onPointerUp: () => game.input.setVirtual(action, false),
    onPointerCancel: () => game.input.setVirtual(action, false),
    onPointerLeave: () => game.input.setVirtual(action, false),
  });
  return (
    <div className="touch">
      <input
        className="touch-throttle"
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={lever}
        aria-label="Throttle"
        onChange={(e) => {
          game.input.lever = Number(e.target.value);
          setLever(game.input.lever);
        }}
      />
      <div className="touch-buttons">
        <button {...hold('pause')}>Pause</button>
        <button {...hold('toggleView')}>View</button>
        <button {...hold('glide')}>Glide</button>
        <button className="primary" {...hold('boost')}>
          Boost
        </button>
      </div>
    </div>
  );
}
