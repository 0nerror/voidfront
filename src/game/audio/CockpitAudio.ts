import type { Bus } from '@/data/sound';
import type { Disposable } from '../core/Disposer';
import { clamp } from '../core/math';
import type { CuePlayer } from './CuePlayer';
import { LoopVoice } from './LoopVoice';
import type { Mixer } from './Mixer';
import type { SampleBank } from './SampleBank';
import type { ShipVoice } from './ShipVoice';

/** What the instruments can see. */
export interface Instruments {
  /** 0..1 */
  hull: number;
  shield: number;
  /** The generator still works, or there is one. */
  shielded: boolean;
  sinceHit: number;
  disrupted: boolean;
  /** Metres to the nearest missile homing on the ship. */
  missile: number | null;
  /** Missile lock on the target, 0..1. */
  lock: number;
  /** Seconds until the ship flies into something, if it holds this course. */
  impactIn: number;
  outOfBounds: boolean;
  /** Changes whenever another target is chosen. */
  target: unknown;
  weapon: unknown;
  hostiles: number;
}

export const quiet = (): Instruments => ({ hull: 1, shield: 1, shielded: true, sinceHit: Infinity, disrupted: false, missile: null, lock: 0, impactIn: Infinity, outOfBounds: false, target: null, weapon: null, hostiles: 0 });

const ALARMS: Bus = 'interface';

/** Tones and warnings. Only the most pressing one sounds at a time, and none goes on for ever. */
export class CockpitAudio implements Disposable {
  private readonly strain: LoopVoice;
  private before = quiet();
  private beep = 0;
  private alarm = 0;
  private alarms = 0;
  private broken = false;
  private regrown = 0;
  private sweep = 3;

  constructor(mixer: Mixer, bank: SampleBank, private readonly cues: CuePlayer, private readonly computer: ShipVoice) {
    this.strain = new LoopVoice(mixer, bank, 'alarm-bed', ALARMS);
  }

  /** A fresh ship: nothing that was true of the last one matters. */
  reset(): void {
    this.before = quiet();
    this.broken = false;
    this.alarms = this.alarm = this.beep = this.regrown = 0;
  }

  update(dt: number, now: Instruments, live: boolean): void {
    const failing = live && now.shielded && now.shield > 0 && now.shield < 0.3 && now.sinceHit < 2.5;
    this.strain.set(failing ? 0.32 * (1 - now.shield / 0.3) + 0.12 : 0, 1 + (0.3 - Math.min(0.3, now.shield)) * 1.1, 6000, 0, 0.08);
    if (!live) return;
    this.shields(dt, now);
    this.beep -= dt;
    this.alarm -= dt;
    this.sweep -= dt;
    const { before, cues, computer } = this;
    if (now.missile !== null && before.missile === null) computer.warn('missile');
    if (now.disrupted && !before.disrupted) computer.warn('engine');
    if (now.outOfBounds) computer.warn('boundary');
    if (now.hull < 0.3 && before.hull >= 0.3) {
      computer.warn('hull');
      this.alarms = 5;
    }
    if (now.target !== before.target && now.target !== null) cues.play('target');
    if (now.weapon !== before.weapon && before.weapon !== null) cues.play('weapon-select');
    if (now.hostiles > 0 && before.hostiles === 0) cues.play('contact');
    this.before = { ...now };

    if (now.missile !== null) {
      // The closer it is, the faster and higher it calls
      const near = clamp(1 - now.missile / 1500, 0, 1);
      if (this.beep <= 0) {
        cues.play('missile-warning', { rate: 0.94 + near * 0.3, gain: 0.7 + near * 0.4 });
        this.beep = 0.85 - near * 0.47;
      }
      return;
    }
    if (now.impactIn < 1.35 && this.alarm <= 0) {
      cues.play('collision-warning');
      computer.warn('collision');
      this.alarm = 1.1;
      return;
    }
    if (now.hull < 0.3 && this.alarm <= 0) {
      // A few times to make the point, then only now and again
      cues.play('alarm-hull', { gain: this.alarms > 0 ? 1 : 0.55, rate: now.hull < 0.15 ? 1.12 : 1 });
      this.alarm = --this.alarms > 0 ? 1.3 : 6;
    }
    if (this.beep > 0) return;
    if (now.lock >= 1) {
      cues.play('locked');
      this.beep = 0.62;
    } else if (now.lock > 0.05) {
      cues.play('lock-step', { rate: 0.9 + now.lock * 0.35 });
      this.beep = 0.34 - now.lock * 0.24;
    } else if (this.sweep <= 0) {
      cues.play('radar', { gain: now.hostiles > 0 ? 0.6 : 1 });
      this.sweep = 7;
    }
  }

  dispose(): void {
    this.strain.dispose();
  }

  private shields(dt: number, now: Instruments): void {
    const { before, cues, computer } = this;
    this.regrown -= dt;
    if (!now.shielded) return;
    if (now.shield <= 0 && before.shield > 0) {
      this.broken = true;
      cues.play('shield-break', { side: 'own' });
      cues.play('alarm-shield', { delay: 0.35 });
      computer.warn('shields');
    } else if (now.shield > before.shield && now.shield - before.shield < 0.2 && now.sinceHit > 1 && this.regrown <= 0 && before.shield < 0.85) {
      cues.play('shield-up', { gain: this.broken ? 1 : 0.55, rate: this.broken ? 1 : 1.12 });
      this.regrown = 9;
    }
    if (this.broken && now.shield > 0.55) {
      this.broken = false;
      computer.warn('restored');
    }
  }
}
