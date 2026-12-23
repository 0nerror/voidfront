import { Vector3 } from 'three';
import { characters, missions, weapons } from '@/data/registry';
import type { GunDef, MissileDef, ShipClass } from '@/data/schemas';
import { cockpitVoices, enemyVoices, type Bus, type Mood, type Volumes } from '@/data/sound';
import type { Disposable } from '../core/Disposer';
import { clamp, damp } from '../core/math';
import { AudioManager, type Desk } from './AudioManager';
import { quiet, type Instruments } from './CockpitAudio';
import type { Line } from './Comms';
import { EngineAudio, idling, type EngineKind, type EngineState } from './EngineAudio';
import type { Reading } from './Mixer';
import type { Flying } from './WeaponAudio';

export type Throttle = 'off' | 'idle' | 'low' | 'max' | 'accelerate' | 'boost';

const HOSTILE = { team: 'hostile' };
const still = new Vector3();
/** Where the enemy, or the explosion, is: ahead and a little to one side. */
const ahead = (metres: number, side = 0): Vector3 => new Vector3(side * metres, 0, -metres);

/**
 * Plays any part of the game's sound on demand, for the sound room and for the checks in
 * scripts/audio.mjs. It works the same controllers through the same mixer as the game does; the
 * only thing it makes up is what is happening.
 */
export class SoundBench implements Disposable {
  readonly audio = new AudioManager();
  onLine: (line: Line | null) => void = () => {};
  /** Shown beside the meters. */
  readonly state: EngineState = { ...idling(), running: false };
  private demand: Throttle = 'off';
  private elapsed = 0;
  private kind: EngineKind = { faction: 'terran', class: 'multirole-fighter' };
  private indoors = false;
  private hull = 1;
  private readonly flying: Flying[] = [];
  private readonly later: Array<{ at: number; run(desk: Desk): void }> = [];
  private clock = 0;
  private firing: { weapon: GunDef; next: number; until: number } | null = null;
  private seen: Instruments = quiet();
  private turn = 0;

  constructor() {
    this.audio.comms.onLine = (line) => this.onLine(line);
  }

  /** Fetch what the buttons need. Call from a click. */
  async open(volumes: Volumes): Promise<void> {
    const { audio } = this;
    audio.setVolumes(volumes);
    audio.unlock();
    await Promise.all([
      audio.bank.warm('loop', [...EngineAudio.loopsFor(this.kind), 'gun-bed', 'missile-motor', 'torpedo-motor', 'alarm-bed', 'radio-hiss']),
      audio.bank.warm('fx', ['laser', 'laser-heavy', 'plasma', 'launch-seeker', 'launch-torpedo', 'boost', 'explosion-fighter', 'explosion-battleship']),
    ]);
  }

  // ------------------------------------------------------------------- engines

  async fit(kind: EngineKind): Promise<void> {
    this.kind = kind;
    this.audio.comms.faction = kind.faction;
    await this.audio.bank.warm('loop', EngineAudio.loopsFor(kind));
    this.audio.rig?.engine.fit(kind);
  }

  throttle(demand: Throttle): void {
    this.demand = demand;
    this.elapsed = 0;
    this.state.running = demand !== 'off';
  }

  /** Hull left, 0..1. Engines suffer below about half. */
  set condition(hull: number) {
    this.hull = hull;
  }

  get condition(): number {
    return this.hull;
  }

  set cockpit(inside: boolean) {
    this.indoors = inside;
    this.audio.cockpit = inside;
  }

  // ------------------------------------------------------------------- weapons

  /** Hold the trigger for a while, at the weapon's own rate. */
  fire(weapon: string, seconds: number): void {
    this.firing = { weapon: weapons.get(weapon) as GunDef, next: this.clock, until: this.clock + seconds };
  }

  /** Launch, burn, and hit something 900 m away. */
  launch(weapon: string): void {
    const def = weapons.get(weapon) as MissileDef;
    const heavy = def.motor === 'torpedo-motor';
    const flight = heavy ? 3.2 : 2;
    this.audio.rig?.weapons.launch(def, null);
    this.flying.push({ weapon: def, position: new Vector3(0, -3, -8), velocity: new Vector3(0, 0, -(heavy ? 240 : 420)), age: 0, owner: { team: 'friendly' } });
    this.after(flight, (desk) => {
      this.flying.length = 0;
      desk.weapons.detonate(def, ahead(heavy ? 300 : 220));
    });
  }

  /** One that is meant for you, and only just misses. */
  incoming(): void {
    this.flying.push({ weapon: weapons.get('seeker') as MissileDef, position: new Vector3(26, 6, -1100), velocity: new Vector3(0, 0, 420), age: 0, owner: HOSTILE });
    this.after(4.6, () => (this.flying.length = 0));
  }

  shields(hits: number, damage: number): void {
    for (let i = 0; i < hits; i++) {
      const left = 1 - (i + 1) / (hits + 1);
      this.after(i * 0.42, (desk) => {
        desk.damage.struck(damage, true, left, ahead(30, i % 2 ? 1 : -1));
        this.seen = { ...quiet(), shield: left, sinceHit: 0 };
      });
    }
    this.after(hits * 0.42 + 0.2, () => (this.seen = { ...quiet(), shield: 0, sinceHit: 0 }));
    this.after(hits * 0.42 + 4, () => (this.seen = { ...quiet(), shield: 0.12, sinceHit: 5 }));
    this.after(hits * 0.42 + 5.5, () => (this.seen = quiet()));
  }

  armour(): void {
    for (const [i, damage] of [12, 20, 60].entries()) this.after(i * 0.55, (desk) => desk.damage.struck(damage, false, 0, ahead(30, i - 1)));
  }

  explode(shipClass: ShipClass): void {
    const large = !shipClass.includes('fighter') && !['light-interceptor', 'bomber', 'gunship', 'experimental'].includes(shipClass);
    this.audio.rig?.damage.destroyed(shipClass, ahead(large ? 700 : 90, 0.25));
  }

  // --------------------------------------------------------------------- music

  music(theme: string, mood: Mood, fury: number, rival: string | null = null): void {
    const music = this.audio.rig?.music;
    if (!music) return;
    if (music.playing !== theme) music.host = theme;
    music.rival = rival;
    music.mood = mood;
    music.fury = fury;
  }

  set fury(v: number) {
    if (this.audio.rig) this.audio.rig.music.fury = v;
  }

  environment(place: string): void {
    this.audio.rig?.environment.enter(place, this.kind.faction);
  }

  // --------------------------------------------------------------------- radio

  /** A few lines from someone in this faction, the commander, or the enemy; or the ship itself. */
  async radio(from: 'wing' | 'command' | 'enemy' | 'cockpit'): Promise<void> {
    const { comms, bank } = this.audio;
    const n = this.turn++;
    if (from === 'cockpit') {
      const id = `cockpit-${cockpitVoices.has(this.kind.faction) ? this.kind.faction : 'terran'}`;
      await bank.warm('voice', [id]);
      comms.warn((['missile', 'shields', 'hull', 'restored', 'collision'] as const)[n % 5]!);
    } else if (from === 'enemy') {
      const voice = [...enemyVoices.values()][n % enemyVoices.size]!;
      await bank.warm('voice', [`enemy-${voice.id}`]);
      comms.say({ who: '', name: voice.callsign, voice: `enemy-${voice.id}`, text: voice.attack[n % voice.attack.length]!, set: 'enemy' });
    } else if (from === 'command') {
      const mission = missions.all().filter((m) => m.briefing.some((l) => characters.get(l.who).faction === this.kind.faction))[n % 4]!;
      await bank.warm('voice', [mission.id]);
      const line = mission.beats.flatMap((b) => b.say)[0] ?? mission.briefing[0]!;
      comms.say({ ...line, set: 'command' });
    } else {
      const pilots = characters.all().filter((c) => c.barks && c.faction === this.kind.faction);
      const who = pilots[n % pilots.length]!;
      await bank.warm('voice', [who.id]);
      const kinds = ['contact', 'missile', 'kill', 'cover', 'regroup', 'worn'] as const;
      const lines = who.barks![kinds[n % kinds.length]!];
      comms.say({ who: who.id, text: lines[n % lines.length]! });
    }
  }

  // ---------------------------------------------------------------- every frame

  update(dt: number): void {
    const { audio, state } = this;
    this.clock += dt;
    this.elapsed += dt;
    audio.comms.update(dt, true);
    const desk = audio.rig;
    if (!desk) return;
    for (let i = this.later.length - 1; i >= 0; i--) {
      if (this.later[i]!.at > this.clock) continue;
      const [due] = this.later.splice(i, 1);
      due!.run(desk);
    }
    this.fly(dt);
    state.hull = this.hull;
    desk.engine.update(dt, state, this.indoors);
    const { firing } = this;
    if (firing && this.clock >= firing.next) {
      desk.weapons.fire(firing.weapon);
      firing.next += 1 / firing.weapon.shotsPerSecond;
      if (this.clock > firing.until) this.firing = null;
    }
    for (const m of this.flying) {
      m.age += dt;
      m.position.addScaledVector(m.velocity, dt);
    }
    desk.weapons.update(dt, [], this.flying, { position: still, team: 'friendly' });
    desk.cockpit.update(dt, this.seen, this.seen.sinceHit < Infinity);
    desk.environment.update(this.indoors ? 1 : 0.4, state.running ? (this.indoors ? 0.45 : 0.9) : 0);
    desk.music.update();
    desk.mixer.update();
  }

  /** What each bus is putting out. */
  read(which: Bus | 'master'): Reading {
    return this.audio.rig?.mixer.read(which) ?? { peak: 0, rms: 0 };
  }

  dispose(): void {
    this.onLine = () => {};
    this.audio.dispose();
  }

  private after(seconds: number, run: (desk: Desk) => void): void {
    this.later.push({ at: this.clock + seconds, run });
  }

  /** A stand-in for the flight model: the same lags, with nobody at the stick. */
  private fly(dt: number): void {
    const { state, demand, elapsed } = this;
    const boosting = demand === 'boost' && elapsed < 6;
    state.throttle = demand === 'off' || demand === 'idle' ? 0 : demand === 'low' ? 0.3 : demand === 'accelerate' ? clamp((elapsed - 0.6) / 0.5, 0, 1) : 1;
    state.boosting = boosting;
    state.thrust = damp(state.thrust, state.throttle, 2.4, dt);
    state.boost = damp(state.boost, boosting ? 1 : 0, 4, dt);
    state.speed = damp(state.speed, state.throttle + state.boost * 0.4, 0.9, dt);
  }
}
