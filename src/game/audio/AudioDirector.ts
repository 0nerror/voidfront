import { Quaternion, Vector3 } from 'three';
import { soundSets } from '@/data/registry';
import type { SimEvent } from '../combat/events';
import type { Disposable } from '../core/Disposer';
import { clamp } from '../core/math';
import type { SectorSim } from '../sector/SectorSim';
import { Synth, type EngineVoice } from './Synth';

/** Metres at which a sound in the world has dropped to half volume. */
const HALF_DISTANCE = 170;

/** Decides what is heard, and from where. The simulation knows nothing about it. */
export class AudioDirector implements Disposable {
  private readonly synth = new Synth();
  private readonly sounds = soundSets.get('default').sounds;
  private engine: EngineVoice | null = null;
  private beep = 0;
  private alarm = 0;
  private readonly ear = new Vector3();
  private readonly turn = new Quaternion();
  private readonly v = new Vector3();

  unlock(): void {
    this.synth.unlock();
    this.engine ??= this.synth.engine();
  }

  set volume(v: number) {
    this.synth.level = v;
  }

  set silent(on: boolean) {
    this.synth.silent = on;
  }

  react(event: SimEvent, sim: SectorSim): void {
    const { player } = sim;
    switch (event.type) {
      case 'shot':
      case 'launch':
        this.at(event.weapon.sound, event.position, event.craft === player ? 0.75 : 1, 0.96 + Math.random() * 0.08);
        break;
      case 'hit':
        this.at(event.shielded ? 'hit-shield' : 'hit-hull', event.point, 1, 0.9 + Math.random() * 0.2);
        if (event.by === player) this.play('confirm');
        break;
      case 'ricochet':
        this.at('ricochet', event.point);
        break;
      case 'detonation':
        this.at('explosion', event.position, 0.8, 1.25);
        break;
      case 'destroyed':
        this.at('explosion', event.position, 1.3, 0.85);
        if (event.craft !== player && event.by === player) this.play('kill');
        break;
      case 'impact':
        this.at('impact', event.point, clamp(event.speed / 50, 0.15, 1));
        break;
      case 'decoy':
        this.at('decoy', event.position);
        break;
      case 'dry':
      case 'refused':
        if (event.craft === player) this.play(event.type);
        break;
      case 'wave':
        this.play('contact');
        break;
      case 'resupply':
      case 'gate':
        this.play(event.type);
        break;
      case 'finish':
        this.play('won');
        break;
      case 'over':
        this.play(event.result.won ? 'won' : 'lost');
        break;
      default:
    }
  }

  /** Continuous sounds: engine, lock tone, missile warning, hull alarm. Once per frame. */
  update(dt: number, sim: SectorSim, eye: Vector3, attitude: Quaternion, live: boolean): void {
    this.ear.copy(eye);
    this.turn.copy(attitude).invert();
    const { player } = sim;
    const { flight, arms } = player;
    this.engine?.set(flight.thrust, flight.boostBlend, live && player.alive);
    if (!live || !player.alive) return;
    this.beep -= dt;
    if (this.beep <= 0) {
      if (player.threats.length > 0) {
        const nearest = Math.min(...player.threats.map((m) => m.position.distanceTo(flight.position)));
        this.play('warning');
        this.beep = clamp(nearest / 1400, 0.11, 0.5);
      } else if (arms.lock >= 1) {
        this.play('locked');
        this.beep = 0.12;
      } else if (arms.lock > 0.05) {
        this.play('lock-step');
        this.beep = 0.32 - arms.lock * 0.18;
      }
    }
    this.alarm -= dt;
    if (this.alarm <= 0 && player.hull < player.def.durability.hull * 0.3) {
      this.play('alarm');
      this.alarm = 1.1;
    }
  }

  dispose(): void {
    this.synth.dispose();
  }

  private play(id: string, gain = 1, pan = 0, pitch = 1): void {
    const sound = this.sounds[id];
    if (sound) this.synth.play(sound, gain, pan, pitch);
  }

  private at(id: string, where: Vector3, gain = 1, pitch = 1): void {
    this.v.copy(where).sub(this.ear);
    const distance = this.v.length();
    this.v.applyQuaternion(this.turn);
    const pan = distance < 1 ? 0 : clamp(this.v.x / distance, -1, 1) * 0.8;
    this.play(id, Math.min(1, (gain * HALF_DISTANCE) / (HALF_DISTANCE + distance)), pan, pitch);
  }
}
