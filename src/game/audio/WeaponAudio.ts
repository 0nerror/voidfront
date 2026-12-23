import { Vector3 } from 'three';
import type { GunDef, MissileDef } from '@/data/schemas';
import type { Disposable } from '../core/Disposer';
import type { Bolt, Missile } from '../combat/Ordnance';
import type { CuePlayer } from './CuePlayer';
import { LoopVoice } from './LoopVoice';
import type { Mixer } from './Mixer';
import type { SampleBank } from './SampleBank';
import { Traffic, type Source } from './Traffic';

/** Guns at least this fast get a bed of sound under their shots. */
const RAPID = 7;
/** A shot passing this close is heard going by, metres. */
const CLOSE_SHAVE = 24;

/** As much of a missile as can be heard. */
export type Flying = Pick<Missile, 'weapon' | 'position' | 'velocity' | 'age'> & { owner: { team: string } };

/** Guns, launchers, motors in flight, and things that only just miss. */
export class WeaponAudio implements Disposable {
  private readonly bed: LoopVoice;
  private readonly motors: Traffic;
  private readonly sources: Source[] = [];
  private firing = 0;
  private bedRate = 1;
  private side = 1;
  private readonly gap = new Vector3();
  private readonly approaching = new WeakMap<Flying, number>();

  constructor(mixer: Mixer, bank: SampleBank, private readonly cues: CuePlayer) {
    this.bed = new LoopVoice(mixer, bank, 'gun-bed', 'weapons');
    this.motors = new Traffic(mixer, bank, cues.spatial, 'weapons', 5);
  }

  /** The player's own guns: close, wide, and alternating from one side to the other. */
  fire(weapon: GunDef): void {
    this.side = -this.side;
    // A big gun sounds bigger: the same family drops a little in pitch as damage rises
    const weight = Math.min(1.12, Math.max(0.88, 1.06 - weapon.damage / 900));
    this.cues.play(weapon.sound, { pan: this.side * 0.22, rate: weight, side: 'own' });
    if (weapon.shotsPerSecond < RAPID) return;
    this.firing = 0.16;
    this.bedRate = 0.8 + weapon.shotsPerSecond / 60;
  }

  /** Someone else's. */
  hear(weapon: GunDef, from: Vector3): void {
    this.cues.at(weapon.sound, from);
  }

  launch(weapon: MissileDef, from: Vector3 | null): void {
    if (from) this.cues.at(weapon.sound, from);
    else this.cues.play(weapon.sound, { pan: (this.side = -this.side) * 0.18, side: 'own' });
  }

  detonate(weapon: MissileDef, at: Vector3): void {
    this.cues.at(weapon.blast, at);
  }

  /** The bed, the motors, and whatever went past the player this frame. */
  update(dt: number, bolts: readonly Bolt[] = [], missiles: readonly Flying[] = [], player: { position: Vector3; team: string } | null = null): void {
    this.firing = Math.max(0, this.firing - dt);
    this.bed.set(this.firing > 0 ? 0.34 : 0, this.bedRate, 7000, 0, this.firing > 0 ? 0.02 : 0.07);
    this.sources.length = 0;
    for (const m of missiles) {
      const heavy = m.weapon.motor === 'torpedo-motor';
      this.sources.push({ key: m, loop: m.weapon.motor, position: m.position, velocity: m.velocity, gain: heavy ? 1.1 : 0.85, rate: 0.85 + Math.min(m.age, 1.2) * 0.2, reach: heavy ? 260 : 120 });
      if (!player || m.owner.team === player.team) continue;
      const range = this.gap.copy(m.position).sub(player.position).length();
      const nearest = this.approaching.get(m) ?? Infinity;
      if (nearest < 90 && range > nearest) {
        this.approaching.set(m, -1); // once each
        this.cues.play('missile-pass', { gain: 1.1 - nearest / 110 });
      } else if (nearest >= 0) this.approaching.set(m, range);
    }
    this.motors.update(this.sources);
    if (!player) return;
    for (const b of bolts) {
      if (b.owner.team === player.team) continue;
      // Has it gone past the player since the last frame?
      const along = this.gap.copy(b.position).sub(player.position).dot(b.direction);
      if (along < 0 || along > b.weapon.speed * Math.max(dt, 1 / 60)) continue;
      const miss = this.gap.addScaledVector(b.direction, -along).length();
      if (miss < CLOSE_SHAVE) this.cues.at('near-miss', b.position, { gain: 1.3 - miss / CLOSE_SHAVE, side: 'own' });
    }
  }

  dispose(): void {
    this.bed.dispose();
    this.motors.dispose();
  }
}
