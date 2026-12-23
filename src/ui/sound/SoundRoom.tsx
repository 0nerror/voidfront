import { useEffect, useRef, useState } from 'react';
import { characters, factions } from '@/data/registry';
import type { ShipClass } from '@/data/schemas';
import { BUSES, VOLUMES, type Mood } from '@/data/sound';
import type { Line } from '@/game/audio/Comms';
import { SoundBench, type Throttle } from '@/game/audio/SoundBench';
import { usePreferences } from '@/stores/preferences';
import { Group, Slider, Toggle } from '@/ui/controls';
import { VolumeSliders } from './VolumeSliders';

const PEOPLE = ['terran', 'veyr', 'sylari', 'kharad'];
const HULLS: Array<[string, string]> = [
  ['light-interceptor', 'Interceptor'], ['multirole-fighter', 'Fighter'], ['heavy-fighter', 'Heavy fighter'], ['bomber', 'Bomber'], ['gunship', 'Gunship'], ['experimental', 'Aetherium fighter'],
];
const DRIVES: Array<[string, string]> = [['', 'Standard engine'], ['tuned', 'Tuned'], ['vectored', 'Vectored'], ['booster', 'High thrust'], ['aether', 'Aetherium']];
const THROTTLES: Array<[Throttle, string]> = [['off', 'Engine off'], ['idle', 'Idle'], ['low', 'Low throttle'], ['max', 'Full throttle'], ['accelerate', 'Accelerate'], ['boost', 'Afterburner']];
const GUNS: Array<[string, string, number]> = [
  ['pulse-laser', 'Laser', 1.6], ['heavy-laser', 'Heavy laser', 1.8], ['plasma-cannon', 'Plasma cannon', 2], ['particle-accelerator', 'Particle accelerator', 2.4], ['ion-cannon', 'Ion cannon', 1.8],
  ['scrap-cannon', 'Scrap cannon', 1.6], ['thorn-caster', 'Thorn caster', 1.6], ['siege-cannon', 'Siege cannon', 0.1],
];
const MISSILES: Array<[string, string]> = [['seeker', 'Missile'], ['hornet', 'Hornet swarm'], ['rocket', 'Rocket'], ['emp-missile', 'EMP missile'], ['torpedo', 'Torpedo']];
const SMALL: Array<[ShipClass, string]> = [['multirole-fighter', 'Fighter'], ['heavy-fighter', 'Heavy fighter'], ['bomber', 'Bomber'], ['gunship', 'Gunship']];
const LARGE: Array<[ShipClass, string]> = [['corvette', 'Corvette'], ['frigate', 'Frigate'], ['cruiser', 'Cruiser'], ['battleship', 'Battleship']];
const PLACES: Array<[string, string]> = [
  ['deep', 'Open space'], ['belt', 'Asteroid field'], ['mine', 'Mining site'], ['station', 'Station'], ['planet', 'Low orbit'], ['derelict', 'Derelicts'], ['ancient', 'Ancient structures'],
];
const MOODS: Array<[Mood, string]> = [
  ['menu', 'Main menu'], ['hangar', 'Hangar'], ['briefing', 'Briefing'], ['explore', 'Exploration'], ['patrol', 'Patrol'], ['combat', 'Combat'], ['major', 'Major engagement'], ['critical', 'Critical'],
  ['victory', 'Victory'], ['defeat', 'Defeat'],
];

/** Every kind of sound in the game on a button, through the game's own controllers and mixer. */
export function SoundRoom({ onExit }: { onExit(): void }) {
  const [bench, setBench] = useState<SoundBench | null>(null);
  const [open, setOpen] = useState(false);
  const [line, setLine] = useState<Line | null>(null);
  useEffect(() => {
    const b = new SoundBench();
    b.onLine = setLine;
    setBench(b);
    if (new URLSearchParams(location.search).has('capture')) Object.assign(window, { __bench: b });
    let last = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      b.update(Math.min(0.1, (now - last) / 1000));
      last = now;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const unsubscribe = usePreferences.subscribe((s) => b.audio.setVolumes(s.prefs.volumes));
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
      b.dispose();
    };
  }, []);
  if (!bench) return null;
  return (
    <div className="soundroom">
      <header>
        <h1>Sound room</h1>
        <button onClick={onExit}>Back to the game</button>
      </header>
      {open ? (
        <div className="soundroom-body">
          <Desk bench={bench} />
          <div className="soundroom-tests">
            <Engines bench={bench} />
            <Weapons bench={bench} />
            <Music bench={bench} />
            <Radio bench={bench} line={line} />
          </div>
        </div>
      ) : (
        <div className="soundroom-gate">
          <p>Hear any engine, weapon, explosion, score or warning through the same mixer the game uses.</p>
          <button
            className="primary"
            autoFocus
            onClick={() => {
              void bench.open(usePreferences.getState().prefs.volumes);
              setOpen(true);
            }}
          >
            Turn the sound on
          </button>
        </div>
      )}
    </div>
  );
}

type Part = { bench: SoundBench };

function Desk({ bench }: Part) {
  const bars = useRef(new Map<string, HTMLElement>());
  useEffect(() => {
    let frame = 0;
    const held = new Map<string, number>();
    const draw = () => {
      for (const [id, bar] of bars.current) {
        const { peak } = bench.read(id as (typeof VOLUMES)[number]);
        const level = Math.max(peak, (held.get(id) ?? 0) * 0.93);
        held.set(id, level);
        // -48 dB to 0
        bar.style.scale = `${Math.max(0, 1 + (20 * Math.log10(level + 1e-6)) / 48)} 1`;
        bar.classList.toggle('hot', level > 0.985);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [bench]);
  return (
    <div className="soundroom-desk">
      <Group title="Mixer">
        <VolumeSliders />
      </Group>
      <Group title="Levels">
        {(['master', ...BUSES] as const).map((id) => (
          <div className="meter" key={id}>
            <span>{id === 'comms' ? 'communications' : id}</span>
            <i>
              <b ref={(el) => void (el ? bars.current.set(id, el) : bars.current.delete(id))} />
            </i>
          </div>
        ))}
      </Group>
    </div>
  );
}

function Pick<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange(v: T): void }) {
  return (
    <label className="pick">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

const nations = PEOPLE.map((id): [string, string] => [id, factions.get(id).name]);

function Engines({ bench }: Part) {
  const [kind, setKind] = useState({ faction: 'terran', class: 'multirole-fighter', drive: '' });
  const [throttle, setThrottle] = useState<Throttle>('off');
  const [inside, setInside] = useState(false);
  const [hull, setHull] = useState(1);
  const [place, setPlace] = useState('deep');
  const fit = (change: Partial<typeof kind>) => {
    const next = { ...kind, ...change };
    setKind(next);
    void bench.fit({ ...next, drive: next.drive || undefined });
  };
  return (
    <Group title="Engine">
      <Pick label="Built by" value={kind.faction} options={nations} onChange={(faction) => fit({ faction })} />
      <Pick label="Ship" value={kind.class} options={HULLS} onChange={(c) => fit({ class: c })} />
      <Pick label="Fitted with" value={kind.drive} options={DRIVES} onChange={(drive) => fit({ drive })} />
      <div className="pads">
        {THROTTLES.map(([id, label]) => (
          <button
            key={id}
            aria-pressed={throttle === id}
            onClick={() => {
              setThrottle(id);
              bench.throttle(id);
            }}
          >
            {label}
          </button>
        ))}
        <button
          aria-pressed={hull < 0.3}
          onClick={() => {
            const next = hull < 0.3 ? 1 : 0.12;
            setHull(next);
            bench.condition = next;
          }}
        >
          Engine damage
        </button>
      </div>
      <Slider
        label="Hull left"
        value={hull}
        min={0.05}
        max={1}
        onChange={(v) => {
          setHull(v);
          bench.condition = v;
        }}
      />
      <Toggle
        label="Heard from the cockpit"
        value={inside}
        onChange={(on) => {
          setInside(on);
          bench.cockpit = on;
        }}
      />
      <Pick
        label="Flying through"
        value={place}
        options={PLACES}
        onChange={(p) => {
          setPlace(p);
          bench.environment(p);
        }}
      />
    </Group>
  );
}

function Weapons({ bench }: Part) {
  return (
    <Group title="Weapons and damage">
      <h3>Guns</h3>
      <div className="pads">
        {GUNS.map(([id, label, seconds]) => (
          <button key={id} onClick={() => bench.fire(id, seconds)}>
            {label}
          </button>
        ))}
      </div>
      <h3>Launchers</h3>
      <div className="pads">
        {MISSILES.map(([id, label]) => (
          <button key={id} onClick={() => bench.launch(id)}>
            {label}
          </button>
        ))}
        <button onClick={() => bench.incoming()}>Near miss</button>
      </div>
      <h3>Taking hits</h3>
      <div className="pads">
        <button onClick={() => bench.shields(5, 12)}>Shield hits, then collapse</button>
        <button onClick={() => bench.shields(2, 70)}>Heavy shield hits</button>
        <button onClick={() => bench.armour()}>Hull hits</button>
      </div>
      <h3>Fighter explosions</h3>
      <div className="pads">
        {SMALL.map(([id, label]) => (
          <button key={id} onClick={() => bench.explode(id)}>
            {label}
          </button>
        ))}
      </div>
      <h3>Capital ship explosions</h3>
      <div className="pads">
        {LARGE.map(([id, label]) => (
          <button key={id} onClick={() => bench.explode(id)}>
            {label}
          </button>
        ))}
      </div>
    </Group>
  );
}

function Music({ bench }: Part) {
  const [theme, setTheme] = useState('gate');
  const [mood, setMood] = useState<Mood>('menu');
  const [fury, setFury] = useState(0.5);
  const play = (t: string, m: Mood) => {
    setTheme(t);
    setMood(m);
    bench.music(t, m, fury);
  };
  return (
    <Group title="Music">
      <Pick label="Theme" value={theme} options={[['gate', 'The Shattered Gate'], ...nations]} onChange={(t) => play(t, mood)} />
      <div className="pads">
        {MOODS.map(([id, label]) => (
          <button key={id} aria-pressed={mood === id} onClick={() => play(theme, id)}>
            {label}
          </button>
        ))}
      </div>
      <Slider
        label="How fierce the fight is"
        value={fury}
        min={0}
        max={1}
        onChange={(v) => {
          setFury(v);
          bench.fury = v;
        }}
      />
    </Group>
  );
}

function Radio({ bench, line }: Part & { line: Line | null }) {
  return (
    <Group title="Communications">
      <div className="pads">
        <button onClick={() => bench.radio('wing')}>Wingman</button>
        <button onClick={() => bench.radio('command')}>Commander</button>
        <button onClick={() => bench.radio('enemy')}>Enemy</button>
        <button onClick={() => void bench.warning()}>Ship's voice</button>
      </div>
      <p className="note" role="log">
        {line ? `${characters.has(line.who) ? characters.get(line.who).callsign : line.name}: ${line.text}` : 'Messages are read, not spoken. Only the ship itself has a voice, set by who built the engine above.'}
      </p>
    </Group>
  );
}
