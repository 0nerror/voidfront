import type { Quaternion, Vector3 } from 'three';
import { places, themes, voiceFiles, type Mood, type Volumes } from '@/data/sound';
import type { ShipDef } from '@/data/schemas';
import type { MissionDef } from '@/data/story';
import type { SimEvent } from '../combat/events';
import type { Disposable } from '../core/Disposer';
import type { SectorSim } from '../sector/SectorSim';
import { Chatter } from './Chatter';
import { CockpitAudio, quiet } from './CockpitAudio';
import { Comms } from './Comms';
import { CuePlayer } from './CuePlayer';
import { DamageAudio } from './DamageAudio';
import { EngineAudio, idling, type EngineKind } from './EngineAudio';
import { EnvironmentAudio } from './EnvironmentAudio';
import { DEFAULT_VOLUMES, Mixer } from './Mixer';
import { orchestra } from './music/compose';
import { MoodKeeper } from './music/mood';
import { MusicDirector } from './music/MusicDirector';
import { engineState, instruments, situation, timeToImpact } from './readings';
import { SampleBank } from './SampleBank';
import { Spatial } from './Spatial';
import { engineOf, Traffic, type Source } from './Traffic';
import { Voices } from './Voices';
import { WeaponAudio } from './WeaponAudio';

/** Where the player is, as far as sound is concerned. */
export type Stage = 'title' | 'hangar' | 'live' | 'paused' | 'debrief';

/** Every controller, behind one mixer. It exists once the browser allows sound. */
export interface Desk {
  context: AudioContext;
  mixer: Mixer;
  voices: Voices;
  cues: CuePlayer;
  engine: EngineAudio;
  weapons: WeaponAudio;
  damage: DamageAudio;
  cockpit: CockpitAudio;
  environment: EnvironmentAudio;
  traffic: Traffic;
  music: MusicDirector;
}

/** What is heard in the first seconds of any fight, so it is fetched before one starts. */
const ESSENTIAL = [
  'laser', 'laser-heavy', 'laser-turret', 'laser-point', 'thorn', 'scrap', 'plasma', 'particle', 'ion', 'builder', 'launch-seeker', 'launch-hornet', 'launch-rocket', 'launch-torpedo', 'launch-emp',
  'blast-missile', 'blast-torpedo', 'blast-emp', 'shield-hit', 'shield-hit-heavy', 'shield-break', 'shield-up', 'hull-hit', 'hull-hit-heavy', 'pierce', 'ricochet', 'collision', 'scrape', 'near-miss',
  'missile-pass', 'decoy', 'explosion-fighter', 'explosion-heavy', 'explosion-bomber', 'explosion-secondary', 'explosion-part', 'boost', 'boost-end', 'surge', 'lock-step', 'locked', 'target',
  'missile-warning', 'alarm-hull', 'alarm-shield', 'collision-warning', 'radar', 'contact', 'weapon-select', 'dry', 'refused', 'hit-confirm', 'kill-confirm', 'objective', 'objective-failed',
  'radio-open', 'radio-close', 'radio-burst', 'jump-in', 'jump-out', 'engine-cough', 'creak', 'disrupted', 'launch-deck', 'rearm', 'gate-pass',
];
const INTERFACE = ['click', 'page', 'buy', 'refused', 'dock', 'medal'];
/** Loops any fight may need. */
const COMMON_LOOPS = ['gun-bed', 'missile-motor', 'alarm-bed', 'radio-hiss'];
const COLLISION_CHECK = 0.12;

/**
 * The one thing the game talks to about sound. It turns what the simulation reports into calls on
 * the controllers, and decides which of them are heard at each stage of the game. The simulation
 * knows nothing about it, and nothing here can slow the simulation down.
 */
export class AudioManager implements Disposable {
  readonly bank = new SampleBank();
  readonly comms = new Comms(this.bank);
  private desk: Desk | null = null;
  private volumes: Volumes = { ...DEFAULT_VOLUMES };
  private theme = 'gate';
  private phase: Stage = 'title';
  private inside = false;
  private setting = { place: 'deep', faction: 'terran' };
  private ship: EngineKind = { faction: 'terran', class: 'multirole-fighter' };
  private briefed = false;
  private outcome: Mood = 'victory';
  private readonly spatial = new Spatial();
  private readonly mood = new MoodKeeper();
  private readonly chatter = new Chatter((s) => this.comms.say(s));
  private readonly passing: Source[] = [];
  private impactIn = Infinity;
  private look = 0;
  private lostAt = -Infinity;
  private jolt = 0;
  private time = 0;
  private wasLive = false;
  private closed = false;

  constructor() {
    // Browsers allow sound only after a click or a key, and phones take it away again
    for (const type of GESTURES) globalThis.addEventListener?.(type, this.unlock, { capture: true, passive: true });
    globalThis.document?.addEventListener('visibilitychange', this.rest);
    void this.bank.warm('fx', INTERFACE);
  }

  /** The controllers, once sound is allowed. The sound room plays them directly. */
  get rig(): Desk | null {
    return this.desk;
  }

  /** Whose music is playing. */
  get playing(): string {
    return this.theme;
  }

  /** Safe to call at any time, and as often as you like. Only does something inside a click or key press. */
  readonly unlock = (): void => {
    if (this.closed) return;
    if (this.desk) {
      if (this.desk.context.state !== 'running' && !globalThis.document?.hidden) void this.desk.context.resume().catch(() => {});
      return;
    }
    if (typeof AudioContext === 'undefined') return;
    let context: AudioContext;
    try {
      context = new AudioContext({ latencyHint: 'interactive' });
    } catch {
      return; // no sound card, or too many pages holding one: play on in silence
    }
    void context.resume().catch(() => {});
    const { bank, comms, spatial } = this;
    const mixer = new Mixer(context);
    const voices = new Voices(mixer);
    const cues = new CuePlayer(mixer, bank, voices, spatial);
    this.desk = {
      context, mixer, voices, cues,
      engine: new EngineAudio(mixer, bank, cues),
      weapons: new WeaponAudio(mixer, bank, cues),
      damage: new DamageAudio(cues),
      cockpit: new CockpitAudio(mixer, bank, cues, comms),
      environment: new EnvironmentAudio(mixer, bank),
      traffic: new Traffic(mixer, bank, spatial, 'engines', 4),
      music: new MusicDirector(mixer, bank),
    };
    comms.connect(mixer, cues);
    mixer.setVolumes(this.volumes);
    mixer.inside = this.inside;
    this.desk.engine.fit(this.ship);
    this.desk.environment.enter(this.setting.place, this.setting.faction);
    this.desk.music.host = this.theme;
    this.score();
    this.desk.music.start();
  };

  // ------------------------------------------------------------------ settings

  setVolumes(volumes: Volumes): void {
    this.volumes = { ...volumes };
    this.desk?.mixer.setVolumes(volumes);
  }

  /** Under the canopy, or watching from outside. */
  set cockpit(inside: boolean) {
    this.inside = inside;
    if (this.desk) this.desk.mixer.inside = inside;
  }

  // -------------------------------------------------------------------- places

  /** Whose music this is: a faction id, or `gate`. */
  set host(theme: string) {
    this.theme = theme;
    if (this.desk) this.desk.music.host = theme;
  }

  /** Get ready to fly: fetch what this sortie will need while the scene is being built. */
  async prepare(ship: ShipDef, sector: { ambience: string }, enemies: readonly string[], mission: MissionDef | null): Promise<void> {
    this.ship = { faction: ship.faction, class: ship.class, drive: ship.drive };
    this.setting = { place: sector.ambience, faction: ship.faction };
    this.comms.faction = ship.faction;
    this.desk?.engine.fit(this.ship);
    this.desk?.environment.enter(sector.ambience, ship.faction);
    const { bank } = this;
    const loops = new Set([
      ...EngineAudio.loopsFor(this.ship), ...EnvironmentAudio.loopsFor(sector.ambience, ship.faction), ...COMMON_LOOPS,
      ...enemies.map((f) => engineOf(f, false).loop), engineOf(ship.faction, false).loop, 'capital', 'torpedo-motor', places.hangar!.loop,
    ]);
    const speech = new Set([`cockpit-${ship.faction}`, ...enemies.map((f) => `enemy-${f}`), ...(mission ? [mission.id, ...speakers(mission)] : [])].filter((f) => voiceFiles.has(f)));
    bank.keepOnly('loop', loops);
    bank.keepOnly('voice', speech);
    const score = orchestra(themes.get(ship.faction) ?? themes.get('gate')!);
    await Promise.all([bank.warm('loop', loops), bank.warm('music', score), bank.warm('fx', ESSENTIAL), bank.warm('voice', speech)]);
  }

  set stage(stage: Stage) {
    const was = this.phase;
    this.phase = stage;
    if (stage === was) return;
    if (stage !== 'live' && stage !== 'paused') this.comms.clear();
    if (stage === 'hangar') {
      this.desk?.voices.silence(null, 0.4);
      this.desk?.environment.enter('hangar', this.setting.faction);
      if (was === 'live' || was === 'paused' || was === 'debrief') this.desk?.cues.play('dock');
    } else if (stage === 'live' && was !== 'paused') {
      this.fresh();
    } else if (stage === 'title') this.desk?.voices.silence(null, 0.4);
    if (stage === 'paused') this.desk?.voices.silence(null, 0.12);
    this.score();
  }

  /** Start of a sortie: catapult, clean instruments, nothing owed from the last one. */
  launch(carrier: boolean): void {
    this.fresh();
    this.desk?.cues.play(carrier ? 'launch-deck' : 'boost', { gain: carrier ? 1 : 0.6 });
  }

  /** A briefing is on screen, and wants quieter music. */
  set briefing(open: boolean) {
    this.briefed = open;
    this.score();
  }

  /** Read a conversation aloud. Returns a way to stop it. */
  read(mission: string, lines: ReadonlyArray<{ who: string; text: string }>): () => void {
    let wanted = true;
    void this.bank.warm('voice', [mission]).then(() => {
      if (wanted && !this.closed && this.phase !== 'live') this.comms.recite(lines);
    });
    return () => {
      wanted = false;
      this.comms.hush();
    };
  }

  // ---------------------------------------------------------------- every frame

  /** Where nothing is being simulated: the flight bay. */
  idle(dt: number): void {
    this.time += dt;
    this.comms.update(dt, true);
    const { desk } = this;
    if (!desk) return;
    desk.engine.update(dt, { ...idling(), running: false }, false);
    desk.weapons.update(dt);
    desk.traffic.update([]);
    desk.cockpit.update(dt, quiet(), false);
    desk.environment.update(0, 1);
    desk.music.update();
    desk.mixer.update();
  }

  update(dt: number, sim: SectorSim, eye: Vector3, attitude: Quaternion): void {
    const live = this.phase === 'live';
    this.time += dt;
    this.comms.update(dt, live);
    const { desk } = this;
    if (!desk) return;
    const { player } = sim;
    const flying = live || this.phase === 'debrief';
    this.spatial.listen(eye, attitude, player.flight.velocity);
    this.jolt = Math.max(0, this.jolt - dt * 2.2);
    const state = engineState(player);
    state.running &&= flying;
    desk.engine.update(dt, state, this.inside && live, this.jolt);
    desk.weapons.update(dt, flying ? sim.ordnance.bolts : [], flying ? sim.ordnance.missiles : [], live && player.alive ? { position: player.flight.position, team: player.team } : null);
    this.passBy(sim, flying);
    if (live && player.alive) {
      this.look -= dt;
      if (this.look <= 0) {
        this.look = COLLISION_CHECK;
        this.impactIn = timeToImpact(sim);
      }
      desk.cockpit.update(dt, instruments(sim, this.impactIn), true);
      this.mood.update(dt, situation(sim, this.time - this.lostAt));
      this.wasLive = true;
    } else desk.cockpit.update(dt, quiet(), false);
    this.score();
    const aboard = !live || !player.alive ? 0 : this.inside ? 1 : 0.4;
    const world = this.phase === 'paused' ? 0.35 : this.inside && live ? 0.45 : 0.9;
    desk.environment.update(aboard, world, player.disrupted > 0 ? 0.3 + Math.random() * 0.5 : 1);
    desk.music.update();
    desk.mixer.update();
  }

  // -------------------------------------------------------------------- events

  react(e: SimEvent, sim: SectorSim): void {
    const { desk } = this;
    const { player } = sim;
    this.speak(e, sim);
    if (e.type === 'destroyed' && e.craft.team === 'friendly' && e.craft !== player && !e.craft.large) this.lostAt = this.time;
    if (e.type === 'mission-over' || e.type === 'over') this.outcome = e.result.won ? 'victory' : 'defeat';
    if (!desk) return;
    const { cues, weapons, damage } = desk;
    switch (e.type) {
      case 'shot':
        if (e.craft === player) weapons.fire(e.weapon);
        else weapons.hear(e.weapon, e.position);
        break;
      case 'launch':
        weapons.launch(e.weapon, e.craft === player ? null : e.position);
        break;
      case 'detonation':
        weapons.detonate(e.weapon, e.position);
        // The blast reports itself, but not whom it caught
        if (player.sinceHit < 0.03 && e.position.distanceTo(player.flight.position) < e.weapon.blastRadius + 6) this.struck(desk, sim, e.weapon.damage, player.shield > 0, e.position);
        break;
      case 'hit':
        if (e.craft === player) this.struck(desk, sim, e.weapon.damage, e.shielded, e.point);
        else {
          damage.landed(e.weapon.damage, e.shielded, e.point, e.craft.large);
          if (e.by === player) cues.play('hit-confirm', { rate: e.shielded ? 1.2 : 0.95 });
        }
        break;
      case 'ricochet':
        cues.at('ricochet', e.point);
        break;
      case 'destroyed':
        damage.destroyed(e.craft.def.class, e.position, e.craft === player);
        if (e.craft !== player && e.by === player) cues.play('kill-confirm', { delay: 0.12 });
        break;
      case 'impact':
        damage.impact(e.speed, e.point, e.craft === player);
        if (e.craft === player) this.jolt = Math.min(1, this.jolt + e.speed / 40);
        break;
      case 'decoy':
        if (e.craft === player) cues.play('decoy', { side: 'own' });
        else cues.at('decoy', e.position);
        break;
      case 'dry':
      case 'refused':
        if (e.craft === player) cues.play(e.type);
        break;
      case 'gate':
        cues.play('gate-pass', { rate: 1 + (e.index % 5) * 0.06 });
        break;
      case 'finish':
        cues.play('objective');
        break;
      case 'resupply':
        cues.play('rearm');
        this.comms.warn('rearmed');
        break;
      case 'disrupted':
        if (e.craft === player) cues.play('disrupted', { side: 'own' });
        else cues.at('disrupted', e.craft.flight.position);
        break;
      case 'part':
        damage.part(e.position, e.part.kind === 'turret');
        if (e.by === player) cues.play('kill-confirm', { delay: 0.1 });
        break;
      case 'arrived':
        cues.at('jump-in', e.position, { gain: e.craft.large ? 1.5 : 0.8, rate: e.craft.large ? 0.72 : 1.05 });
        break;
      case 'departed':
        cues.at('jump-out', e.position, { gain: e.craft.large ? 1.5 : 0.8, rate: e.craft.large ? 0.75 : 1.05 });
        break;
      case 'objective':
        cues.play(e.state === 'failed' ? 'objective-failed' : 'objective', { rate: e.state === 'new' ? 0.84 : 1, gain: e.state === 'new' ? 0.6 : 1 });
        break;
      default:
    }
  }

  /** Buttons and pages: `click`, `page`, `buy`, `refused`, `medal`. */
  ui(id: string): void {
    this.unlock();
    this.desk?.cues.play(id);
  }

  dispose(): void {
    this.closed = true;
    for (const type of GESTURES) globalThis.removeEventListener?.(type, this.unlock, { capture: true });
    globalThis.document?.removeEventListener('visibilitychange', this.rest);
    this.comms.dispose();
    const { desk } = this;
    this.desk = null;
    if (desk) {
      for (const part of [desk.music, desk.engine, desk.weapons, desk.traffic, desk.cockpit, desk.environment, desk.voices, desk.mixer]) part.dispose();
      void desk.context.close().catch(() => {});
    }
    this.bank.dispose();
  }

  // ------------------------------------------------------------------- private

  private struck(desk: Desk, sim: SectorSim, damage: number, shielded: boolean, from: Vector3): void {
    const { player } = sim;
    desk.damage.struck(damage, shielded, player.shield / Math.max(1, player.def.durability.shield), from);
    this.jolt = Math.min(1, this.jolt + (shielded ? 0.12 : 0.3) + damage / 160);
  }

  /** Voices. These run whether or not there is sound, because the subtitles come from them. */
  private speak(e: SimEvent, sim: SectorSim): void {
    if (this.phase !== 'live') return;
    if (e.type === 'say') {
      const wing = sim.mission?.units.all.some((u) => u.crafts.some((c) => c.pilot === e.who)) ?? false;
      this.comms.say({ who: e.who, text: e.text, name: e.who ? '' : 'Reserve', weight: e.idle ? 'chatter' : 'story', distress: e.distress ?? false, set: wing || !e.who ? 'wing' : 'command' });
    } else this.chatter.react(e, sim.player, sim.time);
  }

  /** The engines of ships close by. */
  private passBy(sim: SectorSim, flying: boolean): void {
    const { passing } = this;
    passing.length = 0;
    if (flying) {
      for (const c of sim.crafts) {
        if (!c.alive || c === sim.player || c.def.class === 'object' || c.def.class === 'station') continue;
        const { loop, reach, gain } = engineOf(c.def.faction, c.large);
        const { flight } = c;
        passing.push({
          key: c, loop, reach: c.large ? reach + c.reach : reach, position: flight.position, velocity: flight.velocity,
          gain: gain * (0.45 + 0.55 * flight.thrust + 0.4 * flight.boostBlend), rate: c.large ? 0.9 + 0.2 * flight.thrust : 0.85 + 0.25 * flight.thrust + 0.1 * flight.boostBlend,
        });
      }
    }
    this.desk!.traffic.update(passing);
  }

  /** Tell the orchestra what is going on. */
  private score(): void {
    const { desk, phase } = this;
    if (!desk) return;
    const { music } = desk;
    if (phase === 'title') music.mood = 'menu';
    else if (phase === 'hangar') music.mood = this.briefed ? 'briefing' : 'hangar';
    else if (phase === 'debrief') music.mood = this.outcome;
    else if (this.wasLive) music.mood = this.mood.mood;
    else music.mood = 'patrol';
    music.fury = phase === 'live' ? this.mood.fury : phase === 'paused' ? 0 : 0.35;
    if (phase === 'paused') desk.mixer.duck('briefing', 0.2, 0.6);
  }

  private fresh(): void {
    this.mood.reset();
    this.chatter.reset();
    this.comms.clear();
    this.wasLive = false;
    this.lostAt = -Infinity;
    this.impactIn = Infinity;
    this.jolt = 0;
    this.desk?.cockpit.reset();
    this.desk?.environment.enter(this.setting.place, this.setting.faction);
  }

  /** Whose tune may break into the fight. */
  set rival(faction: string | null) {
    if (this.desk) this.desk.music.rival = faction;
  }

  private readonly rest = (): void => {
    const context = this.desk?.context;
    if (!context) return;
    void (document.hidden ? context.suspend() : context.resume()).catch(() => {});
  };
}

const GESTURES = ['pointerdown', 'pointerup', 'keydown', 'touchend'] as const;

/** Everyone who may speak in a mission, besides those with lines written for it. */
function speakers(mission: MissionDef): string[] {
  const written = [...mission.briefing, ...mission.beats.flatMap((b) => b.say), ...mission.won, ...mission.lost].map((l) => l.who);
  return [...new Set([...mission.units.flatMap((u) => u.pilots), ...written])];
}
