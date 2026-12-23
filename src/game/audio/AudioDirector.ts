import { Quaternion, Vector3 } from 'three';
import { soundSets, themes } from '@/data/registry';
import type { SimEvent } from '../combat/events';
import type { Disposable } from '../core/Disposer';
import { clamp } from '../core/math';
import type { SectorSim } from '../sector/SectorSim';
import type { Music } from './Music';
import { Synth, type EngineVoice } from './Synth';

/** Metres at which a sound in the world has dropped to half volume. */
const HALF_DISTANCE = 170;
/** Enemies inside this make it a fight, as far as the music is concerned. */
const BATTLE_RANGE = 2200;

/** Decides what is heard, and from where. The simulation knows nothing about it. */
export class AudioDirector implements Disposable {
  private readonly synth = new Synth();
  private readonly sounds = soundSets.get('default').sounds;
  private engine: EngineVoice | null = null;
  private music: Music | null = null;
  private loudness = 0.5;
  private theme = 'gate';
  private mood = 0.12;
  private beep = 0;
  private alarm = 0;
  private readonly ear = new Vector3();
  private readonly turn = new Quaternion();
  private readonly v = new Vector3();

  unlock(): void {
    this.synth.unlock();
    this.engine ??= this.synth.engine();
    if (this.music) return;
    this.music = this.synth.score(themes.get(this.theme));
    if (this.music) this.music.volume = this.loudness;
  }

  set volume(v: number) {
    this.synth.level = v;
  }

  set musicVolume(v: number) {
    this.loudness = v;
    if (this.music) this.music.volume = v;
  }

  /** Whose music this is: a faction id, or `gate`. */
  set host(theme: string) {
    this.theme = themes.has(theme) ? theme : 'gate';
    this.music?.play(themes.get(this.theme));
  }

  get playing(): string {
    return this.theme;
  }

  /** Menus are quiet but for the score. */
  set stage(phase: 'menu' | 'paused' | 'live') {
    this.synth.silent = phase === 'menu' || phase === 'paused';
    this.mood = phase === 'live' ? 0.36 : 0.12;
    if (this.music) this.music.intensity = this.mood;
  }

  /** Keep the score going where nothing is being simulated. */
  idle(dt: number): void {
    this.music?.update(dt);
    this.engine?.set(0, 0, false);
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
        this.at('explosion', event.position, event.craft.large ? 6 : 1.3, event.craft.large ? 0.5 : 0.85);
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
      case 'disrupted':
        this.at('disrupted', event.craft.flight.position);
        break;
      case 'part':
        this.at('part-lost', event.position, 3);
        if (event.by === player) this.play('kill');
        break;
      case 'arrived':
      case 'departed':
        this.at('jump', event.position, event.craft.large ? 4 : 1.5);
        break;
      case 'say':
        this.play('comms');
        break;
      case 'objective':
        this.play(event.state === 'failed' ? 'objective-failed' : 'objective');
        break;
      case 'mission-over':
        this.play(event.result.won ? 'won' : 'lost');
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
    if (this.music) {
      if (live) this.music.intensity = this.heat(sim);
      this.music.update(dt);
    }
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

  /** Interface sounds: `click`, `buy`, `refused`. */
  ui(id: string): void {
    this.unlock();
    const sound = this.sounds[id];
    if (sound) this.synth.play(sound, 0.8, 0, 1, true);
  }

  /** How much of a fight this is right now. */
  private heat(sim: SectorSim): number {
    const { player } = sim;
    let near = 0;
    for (const h of sim.hostiles) if (h.def.class !== 'object' && h.flight.position.distanceTo(player.flight.position) < BATTLE_RANGE + h.reach) near += h.large ? 2 : 1;
    const battle = near === 0 ? 0 : 0.36 + Math.min(near, 6) * 0.04;
    const pressed = player.sinceHit < 5 || player.threats.length > 0 ? 0.14 : 0;
    return Math.min(1, this.mood + battle + pressed);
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
