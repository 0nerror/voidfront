import { useEffect, type ReactNode, type RefObject } from 'react';
import { factions, labShots, lightingPresets } from '@/data/registry';
import type { GraphicsLab } from '@/game/lab/GraphicsLab';
import { useLab } from '@/stores/labStore';

type LabRef = RefObject<GraphicsLab | null>;
const shots = labShots.all();
const lights = lightingPresets.all();
const liveries = factions.all().filter((f) => f.id !== 'ancient');

export function LabInterface({ labRef }: { labRef: LabRef }) {
  const { settings, chrome, panelOpen, togglePanel } = useLab();
  useLabKeys(labRef);
  const shot = labShots.get(settings.shot);

  return (
    <div className={chrome ? 'ui' : 'ui ui-hidden'}>
      <header className="masthead">
        <h1>Voidfront</h1>
        <p>The Shattered Gate</p>
      </header>

      <button className="tab" onClick={togglePanel} aria-expanded={panelOpen} aria-controls="ink-panel">
        {panelOpen ? 'Close' : 'Ink and light'}
      </button>
      {panelOpen && <StylePanel />}

      <div className="deck">
        <p className="caption" key={shot.id}>
          {shot.caption}
        </p>
        <Actions labRef={labRef} />
        <nav className="strip" aria-label="Scenes">
          {shots.map((s, i) => (
            <button key={s.id} aria-pressed={s.id === settings.shot} onClick={() => useLab.getState().set({ shot: s.id })}>
              <kbd>{i + 1}</kbd>
              <span>{s.name}</span>
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}

function Actions({ labRef }: { labRef: LabRef }) {
  const boost = (on: boolean) => () => labRef.current?.setBoost(on);
  return (
    <div className="actions">
      <button onPointerDown={boost(true)} onPointerUp={boost(false)} onPointerLeave={boost(false)} onPointerCancel={boost(false)}>
        Hold to boost <kbd>Space</kbd>
      </button>
      <button onClick={() => labRef.current?.launchMissile()}>
        Launch missiles <kbd>F</kbd>
      </button>
      <button onClick={() => labRef.current?.detonate()}>
        Detonate <kbd>X</kbd>
      </button>
    </div>
  );
}

function StylePanel() {
  const { settings: s, set, stats } = useLab();
  const light = lightingPresets.get(s.lighting);
  return (
    <section id="ink-panel" className="panel" aria-label="Style controls">
      <Group title="Lighting">
        <div className="chips">
          {lights.map((l) => (
            <button key={l.id} aria-pressed={l.id === s.lighting} onClick={() => set({ lighting: l.id })}>
              <i style={{ background: `linear-gradient(135deg, ${l.sunColor} 50%, ${l.rimColor} 50%)` }} />
              {l.name}
            </button>
          ))}
        </div>
        <p className="note">{light.note}</p>
      </Group>
      <Group title="Fighter livery">
        <div className="chips">
          {liveries.map((f) => (
            <button key={f.id} aria-pressed={f.id === s.livery} onClick={() => set({ livery: f.id })}>
              <i style={{ background: `linear-gradient(135deg, ${f.livery.slots.primary.base} 50%, ${f.livery.slots.secondary.base} 50%)` }} />
              {f.name.split(' ')[0]}
            </button>
          ))}
        </div>
      </Group>
      <Group title="Print">
        <Slider label="Outline weight" value={s.outline} min={0} max={2} onChange={(outline) => set({ outline })} />
        <Slider label="Screen tone" value={s.halftone} min={0} max={0.8} onChange={(halftone) => set({ halftone })} />
        <Slider label="Glow" value={s.bloom} min={0} max={1.5} onChange={(bloom) => set({ bloom })} />
        <Toggle label="Line art only" value={s.inkOnly} onChange={(inkOnly) => set({ inkOnly })} />
        <Toggle label="Paper and misprint" value={s.paper} onChange={(paper) => set({ paper })} />
        <Toggle label="Supersample 1.5x" value={s.supersample} onChange={(supersample) => set({ supersample })} />
        <Toggle label="Freeze time" value={s.paused} onChange={(paused) => set({ paused })} />
      </Group>
      {stats && (
        <p className="note stats">
          {stats.fps.toFixed(0)} fps, {stats.drawCalls} draws, {(stats.triangles / 1000).toFixed(0)}k triangles, {stats.width}×{stats.height}
        </p>
      )}
    </section>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="group">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

function Slider(p: { label: string; value: number; min: number; max: number; onChange(v: number): void }) {
  return (
    <label className="slider">
      <span>{p.label}</span>
      <input type="range" min={p.min} max={p.max} step={0.01} value={p.value} onChange={(e) => p.onChange(Number(e.target.value))} />
      <output>{p.value.toFixed(2)}</output>
    </label>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange(v: boolean): void }) {
  return (
    <label className="toggle">
      <span>{label}</span>
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function useLabKeys(labRef: LabRef): void {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const store = useLab.getState();
      const shot = shots[Number(e.key) - 1];
      if (shot) store.set({ shot: shot.id });
      else if (e.code === 'Space') {
        e.preventDefault();
        labRef.current?.setBoost(true);
      } else if (e.code === 'KeyF') labRef.current?.launchMissile();
      else if (e.code === 'KeyX') labRef.current?.detonate();
      else if (e.code === 'KeyP') store.set({ paused: !store.settings.paused });
      else if (e.code === 'KeyH') store.toggleChrome();
    };
    const release = () => labRef.current?.setBoost(false);
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') release();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', release);
    };
  }, [labRef]);
}
