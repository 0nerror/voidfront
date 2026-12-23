import { describe, expect, it } from 'vitest';
import { bindingSets } from '@/data/registry';
import { ACTIONS } from '@/data/schemas';
import { actionsFor, actionValue, codeName, readPad, shapeStick } from '@/game/input/bindings';
import { defaultPreferences, parsePreferences, rebind } from '@/stores/preferences';
import { formatTime } from '@/ui/format';

const { bindings } = bindingSets.get('default');

describe('default bindings', () => {
  it('cover every action and never share a control', () => {
    const seen = new Set<string>();
    for (const action of ACTIONS) {
      expect(bindings[action].length).toBeGreaterThan(0);
      for (const code of bindings[action]) {
        expect(seen.has(code), `${code} is bound twice`).toBe(false);
        seen.add(code);
        expect(codeName(code)).not.toMatch(/^(Key|Digit|Pad:|Mouse\d)/);
      }
    }
  });
});

describe('reading controls', () => {
  it('takes the strongest of the controls bound to an action', () => {
    const read = (c: string) => (c === 'Pad:a1-' ? 0.4 : 0);
    expect(actionValue(bindings, 'pitchUp', read)).toBe(0.4);
    expect(actionsFor(bindings, 'KeyV')).toEqual(['toggleView']);
  });

  it('ignores a resting stick, and reaches full deflection', () => {
    const pad = { buttons: [0, 1], axes: [0.1, -1, 0.6] };
    expect(readPad(pad, 'a0+')).toBe(0);
    expect(readPad(pad, 'a1-')).toBe(1);
    expect(readPad(pad, 'a1+')).toBe(0);
    expect(readPad(pad, 'a2+')).toBeGreaterThan(0.1);
    expect(readPad(pad, 'b1')).toBe(1);
    expect(readPad(pad, 'b9')).toBe(0);
  });

  it('shapes the mouse stick by distance, keeping its direction', () => {
    expect(shapeStick(0.03, 0.02)).toEqual({ x: 0, y: 0 });
    const s = shapeStick(0.6, 0.6);
    expect(s.x).toBeCloseTo(s.y);
    expect(Math.hypot(shapeStick(0, -1).x, shapeStick(0, -1).y)).toBeCloseTo(1);
  });
});

describe('preferences', () => {
  it('survive a round trip and shrug off damage', () => {
    const prefs = { ...defaultPreferences(), sensitivity: 1.7, best: { 'inner-approach': [0, 3.2] } };
    expect(parsePreferences(JSON.stringify(prefs))).toEqual(prefs);
    for (const bad of [null, '', '{', '{"version":9}', JSON.stringify({ ...prefs, sensitivity: 'fast' })]) {
      expect(parsePreferences(bad)).toEqual(defaultPreferences());
    }
  });

  it('version 1 keeps chosen controls and best times, and gains weapons', () => {
    const { clears: _c, sector: _s, difficulty: _d, volumes: _v, ...rest } = defaultPreferences();
    const flight = ACTIONS.filter((a) => !['firePrimary', 'fireSecondary', 'decoy', 'cycleSecondary', 'targetAhead', 'targetNext'].includes(a));
    const v1 = {
      ...rest, version: 1, sensitivity: 1.4, best: { 'inner-approach': [0, 41] },
      bindings: {
        ...Object.fromEntries(flight.map((a) => [a, bindings[a]])),
        throttleUp: ['KeyW', 'Pad:b7'], throttleDown: ['KeyS', 'Pad:b6'], boost: ['ShiftLeft', 'Mouse2', 'Pad:b0'], glide: ['KeyF', 'Pad:b1'],
      },
    };
    const prefs = parsePreferences(JSON.stringify(v1));
    expect(prefs.sensitivity).toBe(1.4);
    expect(prefs.best['inner-approach']).toEqual([0, 41]);
    expect(prefs.bindings.glide).toEqual(['KeyF', 'Pad:b1']); // chosen: kept
    expect(prefs.bindings.boost).toEqual(bindings.boost); // untouched: moved off the right mouse button
    expect(prefs.bindings.fireSecondary).toEqual(['Mouse2', 'Pad:b6']); // F was taken
    const codes = ACTIONS.flatMap((a) => prefs.bindings[a]);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('forgets sectors and difficulties that no longer exist', () => {
    const prefs = parsePreferences(JSON.stringify({ ...defaultPreferences(), sector: 'gone', difficulty: 'gone' }));
    expect(prefs.sector).toBe(defaultPreferences().sector);
    expect(prefs.difficulty).toBe('normal');
  });

  it('rebinding takes the control from its old action and keeps other devices', () => {
    const next = rebind(bindings, 'boost', 'KeyV');
    expect(next.boost).toEqual(['KeyV', 'Pad:b0']);
    expect(next.toggleView).toEqual(['Pad:b3']);
    expect(bindings.toggleView).toContain('KeyV');
  });
});

it('formats lap times', () => {
  expect(formatTime(0)).toBe('0:00.00');
  expect(formatTime(72.348)).toBe('1:12.35');
  expect(formatTime(59.999)).toBe('1:00.00');
});
