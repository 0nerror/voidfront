import { ACTIONS, type Action, type Bindings } from '@/data/schemas';

/** Reads how far a physical control is pressed, 0..1. */
export type CodeReader = (code: string) => number;

export const actionValue = (bindings: Bindings, action: Action, read: CodeReader): number =>
  bindings[action].reduce((most, code) => Math.max(most, read(code)), 0);

export const actionsFor = (bindings: Bindings, code: string): Action[] => ACTIONS.filter((a) => bindings[a].includes(code));

export interface PadSnapshot {
  buttons: readonly number[];
  axes: readonly number[];
}

const PAD_DEADZONE = 0.14;

/** `b7` or `a1-` against a gamepad snapshot. */
export function readPad(pad: PadSnapshot, control: string): number {
  const index = parseInt(control.slice(1), 10);
  if (control[0] === 'b') return pad.buttons[index] ?? 0;
  const value = (pad.axes[index] ?? 0) * (control.endsWith('-') ? -1 : 1);
  return value <= PAD_DEADZONE ? 0 : shape((value - PAD_DEADZONE) / (1 - PAD_DEADZONE));
}

/** Soft near the centre for aiming, full authority at the edge. */
export const shape = (v: number): number => Math.pow(Math.min(1, Math.max(0, v)), 1.5);

const STICK_DEADZONE = 0.05;

/** Radial dead zone and response curve, so diagonals behave like the axes. */
export function shapeStick(x: number, y: number): { x: number; y: number } {
  const r = Math.hypot(x, y);
  if (r <= STICK_DEADZONE) return { x: 0, y: 0 };
  const k = shape((r - STICK_DEADZONE) / (1 - STICK_DEADZONE)) / r;
  return { x: x * k, y: y * k };
}

const NAMES: Record<string, string> = {
  ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl',
  AltLeft: 'Left Alt', AltRight: 'Right Alt', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc',
  Mouse0: 'Left mouse', Mouse1: 'Middle mouse', Mouse2: 'Right mouse',
  'Pad:b0': 'Pad A', 'Pad:b1': 'Pad B', 'Pad:b2': 'Pad X', 'Pad:b3': 'Pad Y', 'Pad:b4': 'Pad LB', 'Pad:b5': 'Pad RB',
  'Pad:b6': 'Pad LT', 'Pad:b7': 'Pad RT', 'Pad:b8': 'Pad Back', 'Pad:b9': 'Pad Start', 'Pad:b10': 'Pad L3', 'Pad:b11': 'Pad R3',
  'Pad:b12': 'D-pad ↑', 'Pad:b13': 'D-pad ↓', 'Pad:b14': 'D-pad ←', 'Pad:b15': 'D-pad →',
  'Pad:a0-': 'Left stick ←', 'Pad:a0+': 'Left stick →', 'Pad:a1-': 'Left stick ↑', 'Pad:a1+': 'Left stick ↓',
  'Pad:a2-': 'Right stick ←', 'Pad:a2+': 'Right stick →', 'Pad:a3-': 'Right stick ↑', 'Pad:a3+': 'Right stick ↓',
};

export const codeName = (code: string): string =>
  NAMES[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Pad:/, 'Pad ').replace(/([a-z])([A-Z0-9])/g, '$1 $2');
