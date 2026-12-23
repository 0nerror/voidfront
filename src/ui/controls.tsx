import type { ReactNode } from 'react';

export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="group">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export function Slider(p: { label: string; value: number; min: number; max: number; onChange(v: number): void }) {
  return (
    <label className="slider">
      <span>{p.label}</span>
      <input type="range" min={p.min} max={p.max} step={0.01} value={p.value} onChange={(e) => p.onChange(Number(e.target.value))} />
      <output>{p.value.toFixed(2)}</output>
    </label>
  );
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange(v: boolean): void }) {
  return (
    <label className="toggle">
      <span>{label}</span>
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
