import { Mesh, Vector2, Vector3 } from 'three';
import { difficulties, environments, factions, sectors } from '@/data/registry';
import type { Volumes } from '@/data/sound';
import type { Action, ShipDef } from '@/data/schemas';
import { MissionPilot } from '../ai/MissionPilot';
import { AudioManager } from '../audio/AudioManager';
import type { Line } from '../audio/Comms';
import { neutralPilot } from '../combat/Craft';
import type { EncounterResult, SimEvent } from '../combat/events';
import type { Disposable } from '../core/Disposer';
import { GameLoop, type LoopClient } from '../core/GameLoop';
import { Random } from '../core/random';
import { ShowRoom } from '../hangar/ShowRoom';
import { InputManager, type InputSettings } from '../input/InputManager';
import type { MissionResult, WingOrder } from '../mission/Mission';
import { COCKPIT_EYE } from '../models/ModelLibrary';
import type { ShipModel } from '../models/ShipModel';
import type { Shot } from '../rendering/camera/CameraRig';
import { ToonMaterial } from '../rendering/materials/ToonMaterial';
import { SectorScene, shipsIn } from '../sector/SectorScene';
import type { Assignment } from '../sector/SectorSim';
import { breathe, DEFAULT_STYLE, SpaceStage, type Progress, type StageOptions, type StageStats } from '../world/SpaceStage';
import { autoLevel } from './assists';
import { Autopilot } from './Autopilot';
import type { HudFrame } from './HudFrame';
import { HudWriter } from './HudWriter';
import type { Medal } from './NavCourse';

export type FlightPhase = 'loading' | 'title' | 'hangar' | 'flying' | 'paused' | 'debrief';
export const VIEWS = ['chase', 'cockpit', 'cinema'] as const;
export type FlightView = (typeof VIEWS)[number];

export interface FlightSettings extends InputSettings {
  autoLevel: boolean;
  view: FlightView;
  shake: number;
  supersample: boolean;
  volumes: Volumes;
  /** Open each mission with a fly-past. */
  cinematics: boolean;
}

/** Everything needed to put someone in a cockpit somewhere. */
export interface Sortie {
  sector: string;
  /** Already fitted with whatever it carries. */
  ship: ShipDef;
  /** Difficulty id. */
  difficulty: string;
  /** A story mission. Without one, the sector's own dogfight or course runs. */
  assignment: Assignment | null;
}

export type FlightNotice =
  | { kind: 'finish'; time: number; medal: Medal | null; record: boolean }
  | { kind: 'wave'; wave: number; waves: number; count: number }
  | { kind: 'title'; title: string; place: string }
  /** `from` is the carrier; none between the waves of a dogfight. */
  | { kind: 'resupply'; from: string | null }
  | { kind: 'deck'; ship: string }
  | { kind: 'destroyed' | 'recalled' };

export interface FlightHooks {
  onProgress: Progress;
  onPhase(phase: FlightPhase): void;
  onView(view: FlightView): void;
  onNotice(notice: FlightNotice | null): void;
  /** A new best course run in this sector, as split times. */
  onBest(sector: string, splits: number[]): void;
  /** A dogfight ended. */
  onResult(sector: string, difficulty: string, result: EncounterResult): void;
  onMission(result: MissionResult): void;
  /** Someone is speaking on the radio, or with null nobody is. Lasts as long as the voice does. */
  onLine(line: Line | null): void;
  /** Which line of a briefing or debrief is being read aloud. */
  onRecite(text: string | null): void;
  onStats(stats: StageStats): void;
  /** Something the player has to know, that only reloading the page will mend. */
  onTrouble(message: string): void;
}

const ORDERS: Partial<Record<Action, WingOrder>> = {
  orderAttack: 'attack', orderDefend: 'defend', orderEngage: 'engage', orderReport: 'report', orderWithdraw: 'withdraw',
};
/** Longest wait for recordings to arrive before a launch, milliseconds. */
const SOUND_PATIENCE = 6000;
/** Length of the fly-past that opens a mission. */
const OPENING = 3.4;

/** Composition root of the flyable game. Owns the loop; React only calls its methods. */
export class FlightGame implements LoopClient, Disposable {
  readonly loop: GameLoop;
  readonly input: InputManager;
  /** Called after each rendered frame, for a HUD that writes to the page directly. */
  onFrame: ((hud: HudFrame) => void) | null = null;
  readonly audio = new AudioManager();
  private readonly writer = new HudWriter();
  private readonly stage: SpaceStage;
  private readonly controls = neutralPilot();
  private scene!: SectorScene;
  private sortie: Sortie;
  private room: ShowRoom | null = null;
  private readonly aside = new Vector2();
  private readonly gaze = new Vector3();
  private readonly lateral = new Vector3();
  private phase: FlightPhase = 'loading';
  private cockpit: Mesh | null = null;
  private scripted = false;
  private racer: Autopilot | null = null;
  private pilot: MissionPilot | null = null;
  /** Seconds of opening fly-past left. */
  private opening = 0;
  /** Raised by every change of place, so a slow load that has been overtaken gives up. */
  private ticket = 0;
  private readonly soundFaults = new Set<string>();
  private readonly abort = new AbortController();

  constructor(
    canvas: HTMLCanvasElement,
    /** What flies behind the title screen. */
    private readonly demo: Sortie,
    private settings: FlightSettings,
    /** Best course times by sector id. */
    private readonly best: () => Readonly<Record<string, number[]>>,
    private readonly hooks: FlightHooks,
    options: StageOptions = {},
  ) {
    this.sortie = demo;
    this.stage = new SpaceStage(canvas, options);
    this.input = new InputManager(canvas, settings, { onAction: (a) => this.act(a), onInterrupted: () => this.pause() });
    this.loop = new GameLoop(this);
    canvas.addEventListener(
      'webglcontextlost',
      () => {
        this.pause();
        this.loop.stop();
        hooks.onTrouble('The graphics driver stopped. Reload the page to carry on. Your career is saved.');
      },
      { signal: this.abort.signal },
    );
    this.audio.comms.onLine = (line) => hooks.onLine(line);
    this.audio.comms.onRecite = (text) => hooks.onRecite(text);
  }

  get sim(): SectorScene['sim'] {
    return this.scene.sim;
  }

  get hud(): HudFrame {
    return this.writer.frame;
  }

  /** Whether this sortie is part of a story. */
  get onMission(): boolean {
    return this.sortie.assignment !== null;
  }

  /** Go to the title for the first time. */
  async load(): Promise<void> {
    await this.enterTitle();
  }

  // ------------------------------------------------------------------ controls

  apply(settings: FlightSettings): void {
    const view = this.settings.view;
    this.settings = settings;
    this.input.configure(settings);
    this.audio.setVolumes(settings.volumes);
    this.stage.rig.shakeScale = settings.shake;
    this.stage.setQuality(settings.supersample ? 1.5 : 1);
    if (settings.view !== view && this.playing) this.frame();
    this.audio.cockpit = settings.view === 'cockpit';
  }

  resize(width: number, height: number, dpr: number): void {
    // Menus sit on the left of a wide screen and the bottom of a tall one, so show ships in what is left
    this.aside.set(width > height * 1.15 ? 0.36 : 0, width > height * 1.15 ? 0 : -0.16);
    this.stage.resize(width, height, dpr);
  }

  /** Load a sortie and take the controls. */
  async launch(sortie: Sortie): Promise<void> {
    this.audio.unlock();
    this.input.reserve();
    let ready = false;
    try {
      ready = await this.build(sortie);
    } finally {
      if (!ready) this.input.unreserve();
    }
    if (ready) this.fly();
  }

  /** Take the controls at the start of the sortie already loaded. */
  fly(): void {
    this.audio.unlock();
    this.begin(this.sortie.difficulty);
    this.racer = this.pilot = null;
    this.input.lever = 0.6;
    const { assignment } = this.sortie;
    this.opening = assignment && this.settings.cinematics && !this.scripted ? OPENING : 0;
    this.setPhase('flying');
    this.audio.launch(assignment !== null);
    if (assignment) this.hooks.onNotice({ kind: 'title', title: assignment.mission.title, place: assignment.mission.location });
    this.frame();
  }

  pause(): void {
    if (this.phase === 'flying') this.setPhase('paused');
  }

  resume(): void {
    if (this.phase === 'paused') this.setPhase('flying');
  }

  /** The title, where the computer flies behind the menu. */
  async enterTitle(): Promise<void> {
    if (!(await this.build(this.demo))) return;
    this.begin('normal');
    this.engagePilot(0.62, 'elite');
    this.setPhase('title');
    this.frame();
  }

  /** The flight bay, with a ship on the pad. The stars outside are wherever the pilot last was. */
  async enterHangar(faction: string, ship: ShipDef): Promise<void> {
    const ticket = ++this.ticket;
    if (!this.room) {
      this.room = new ShowRoom(this.stage.pipeline.shared, faction);
      this.stage.pipeline.world.add(this.room.group);
    }
    this.room.host = faction;
    this.audio.host = faction;
    await this.display(ship);
    if (ticket !== this.ticket) return;
    this.stage.effects.clear();
    this.hooks.onNotice(null);
    this.setPhase('hangar');
    this.frame();
  }

  /** Change the ship on show. */
  async display(ship: ShipDef): Promise<void> {
    const { room, stage } = this;
    if (!room) return;
    const model = await stage.models.load(ship);
    if (stage.disposed) return;
    room.show(ship, model);
    if (this.phase === 'hangar') this.frame();
  }

  /** Turn the camera round whatever is on show. */
  orbit(dx: number, dy: number, zoom = 1): void {
    if (this.phase !== 'hangar') return;
    this.stage.rig.rotateBy(dx, dy);
    this.stage.rig.zoomBy(zoom);
  }

  /** Deterministic still for art review and tests: the computer flies for `seconds`. */
  async still(seconds: number, view: FlightView, nerve = 0.8, sortie: Sortie = this.demo): Promise<void> {
    this.scripted = true;
    this.settings = { ...this.settings, view };
    if (!(await this.build(sortie))) return;
    this.fly();
    this.engagePilot(nerve, 'elite');
    for (let t = 0; t < seconds && this.phase === 'flying'; t += this.loop.step) {
      this.fixedUpdate(this.loop.step);
      this.present(1, this.loop.step);
    }
    this.render(1, this.loop.step);
  }

  // ---------------------------------------------------------------- loop client

  fixedUpdate(dt: number): void {
    if (this.phase === 'loading' || this.phase === 'paused') return;
    const { stage } = this;
    stage.pipeline.shared.frame.uTime.value += dt;
    stage.backdrop.update(dt);
    if (this.phase === 'hangar') return;
    const { sim, controls } = this;
    if (this.pilot) {
      this.pilot.think(dt);
      Object.assign(controls, sim.player.controls);
    } else if (this.racer && sim.course) {
      Object.assign(controls, neutralPilot());
      this.racer.steer(sim.player.flight, sim.gates[sim.course.next]!.position, controls);
    } else {
      this.input.sample(controls, dt);
      if (this.opening > 0) this.passBy(dt);
      if (this.settings.autoLevel) autoLevel(controls, sim.player.flight.quaternion);
    }
    for (const event of this.scene.step(controls, dt)) this.react(event);
    stage.effects.update(dt);
  }

  render(alpha: number, frameDt: number): void {
    if (this.phase === 'loading') return;
    if (this.phase === 'hangar') {
      this.drawHangar(frameDt);
      this.sound(() => this.audio.idle(frameDt));
    } else {
      if (!this.scripted) this.input.poll();
      this.draw(alpha, frameDt);
      const { rig } = this.stage;
      this.sound(() => this.audio.update(frameDt, this.sim, rig.camera.position, rig.camera.quaternion));
      if (this.playing) {
        this.writer.write(this.scene, this.input, rig.camera, frameDt, this.phase === 'flying' ? alpha * this.loop.step : 0);
        this.onFrame?.(this.hud);
      }
    }
    const stats = this.stage.track(frameDt);
    if (stats) this.hooks.onStats(stats);
  }

  dispose(): void {
    this.ticket++;
    this.abort.abort();
    this.loop.stop();
    this.input.dispose();
    this.audio.dispose();
    this.scene?.dispose();
    this.cockpit?.geometry.dispose();
    this.room?.dispose();
    this.stage.dispose();
  }

  // -------------------------------------------------------------------- private

  /** Sound may fail without taking the ship with it. Each fault is reported once. */
  private sound(work: () => void): void {
    try {
      work();
    } catch (e) {
      const fault = String(e);
      if (this.soundFaults.has(fault)) return;
      this.soundFaults.add(fault);
      console.error('Sound:', e);
    }
  }

  /** In the pilot's seat, whether or not time is moving. */
  private get playing(): boolean {
    return this.phase === 'flying' || this.phase === 'paused';
  }

  private setPhase(phase: FlightPhase): void {
    this.phase = phase;
    if (phase !== 'loading') this.audio.stage = phase === 'flying' ? 'live' : phase;
    if (phase === 'title') this.audio.host = 'gate';
    else if (phase === 'flying') this.audio.host = this.sortie.ship.faction;
    if (!this.scripted) this.input.setFlying(phase === 'flying');
    this.hooks.onPhase(phase);
  }

  /**
   * Make the scene for a sortie, replacing the current one. Resolves false if something else was
   * asked for meanwhile. Asking for the sortie already loaded costs nothing.
   */
  private async build(sortie: Sortie): Promise<boolean> {
    const ticket = ++this.ticket;
    const { stage, hooks } = this;
    const stale = () => ticket !== this.ticket || stage.disposed;
    const now = this.sortie;
    if (this.scene && now.sector === sortie.sector && now.assignment === sortie.assignment && now.ship.id === sortie.ship.id && !sortie.assignment) {
      this.sortie = sortie; // same place and ships: only the difficulty can differ, and starting over sets that
      return true;
    }
    this.setPhase('loading');
    const sector = sectors.get(sortie.sector);
    hooks.onProgress(0, 'Painting the nebula');
    await breathe();
    if (stale()) return false;
    if (!(await stage.enter(environments.get(sector.environment), (f, label) => hooks.onProgress(f * 0.55, label))) || stale()) return false;

    const { ship, assignment } = sortie;
    const models = new Map<string, ShipModel>();
    const wanted = [ship, ...shipsIn(sector, assignment)];
    for (const [i, def] of wanted.entries()) {
      hooks.onProgress(0.55 + (0.2 * i) / wanted.length, 'Laying down hulls');
      await breathe();
      models.set(def.id, await stage.models.load(def));
      if (stale()) return false;
    }
    hooks.onProgress(0.78, `Charting ${sector.name.replace(/^The /, 'the ')}`);
    await breathe();
    if (stale()) return false;
    this.scene?.dispose();
    this.sortie = sortie;
    const scene = (this.scene = new SectorScene(stage, sector, ship, models, difficulties.get(sortie.difficulty), assignment));
    stage.pipeline.world.add(scene.group);
    const best = this.best()[sector.id];
    if (scene.sim.course && best?.length === scene.sim.gates.length) scene.sim.course.best = best;
    const enemy = scene.sim.crafts.find((c) => c.team === 'hostile')?.def.faction ?? 'veyr';
    this.audio.rival = enemy;
    stage.setLiveries(factions.get(enemy).livery, factions.get(ship.faction).livery);
    stage.applyLighting(sector.lighting);
    stage.applyStyle(DEFAULT_STYLE);
    this.addCockpit(ship);
    this.apply(this.settings);

    if (sortie !== this.demo) {
      hooks.onProgress(0.88, 'Tuning the radio');
      const enemies = [...new Set(scene.sim.crafts.filter((c) => c.team === 'hostile').map((c) => c.def.faction).concat(enemy))];
      // Sound that is late is only missing for a moment, so never keep a pilot waiting long for it
      await Promise.race([this.audio.prepare(ship, sector, enemies, assignment?.mission ?? null), new Promise((go) => setTimeout(go, SOUND_PATIENCE))]);
      if (stale()) return false;
    }
    hooks.onProgress(0.94, 'Warming the shaders');
    await breathe();
    if (stale()) return false;
    this.warm();
    hooks.onProgress(1, 'Ready');
    return true;
  }

  /** Draw once with everything showing, so nothing compiles or uploads mid-fight. */
  private warm(): void {
    const { sim } = this;
    const { position, quaternion } = sim.player.flight;
    for (const c of sim.crafts) c.place(position.clone().setY(position.y + c.id * 8), quaternion.clone(), 0);
    this.stage.primeEffects(position);
    this.frame();
    if (this.cockpit) this.cockpit.visible = true;
    this.draw(1, 0);
  }

  private begin(difficulty: string): void {
    this.sim.restart(difficulties.get(difficulty));
    this.stage.effects.clear();
    this.hooks.onNotice(null);
  }

  /** Hand the player's ship to the computer. */
  private engagePilot(nerve: number, skill: string): void {
    this.racer = this.pilot = null;
    if (this.sim.course) this.racer = new Autopilot(nerve);
    else this.pilot = new MissionPilot(this.sim, difficulties.get(skill), new Random(9));
  }

  /** Hold the ship steady while the camera swings round it. Any real input ends it. */
  private passBy(dt: number): void {
    const { controls } = this;
    this.opening -= dt;
    const touched = Math.hypot(controls.pitch, controls.yaw) > 0.12 || controls.firePrimary || controls.boost;
    if (this.opening > 0 && !touched) return;
    this.opening = 0;
    this.frame();
  }

  private act(action: Action): void {
    if (this.phase === 'title' || this.phase === 'hangar' || this.phase === 'loading') return;
    const { sim } = this;
    if (action === 'pause') {
      if (this.phase === 'paused') this.resume();
      else this.pause();
      return;
    }
    if (action === 'restart' && this.phase === 'debrief' && !this.sortie.assignment) this.fly();
    if (this.phase !== 'flying') return;
    const order = ORDERS[action];
    if (order) sim.command(order);
    else if (action === 'toggleView') this.hooks.onView(VIEWS[(VIEWS.indexOf(this.settings.view) + 1) % VIEWS.length]!);
    else if (action === 'restart') this.fly();
    else if (action === 'cycleSecondary') sim.player.arms.cycle();
    else if (action === 'targetAhead') sim.targetAhead();
    else if (action === 'targetNext') sim.targetNext();
    else if (action === 'targetPart') sim.targetPart();
  }

  private react(event: SimEvent): void {
    const { sim, hooks } = this;
    if (this.phase === 'title') {
      if (event.type === 'finish') sim.course?.reset();
      if (event.type === 'respawned') this.frame();
      if (event.type === 'over') {
        this.begin('normal');
        this.engagePilot(0.62, 'elite');
        this.frame();
      }
      return;
    }
    this.sound(() => this.audio.react(event, sim));
    this.writer.note(event, this.scene);
    switch (event.type) {
      case 'finish':
        if (event.record && sim.course?.best && !this.scripted) hooks.onBest(this.sortie.sector, sim.course.best);
        hooks.onNotice({ kind: 'finish', time: event.time, medal: event.medal, record: event.record });
        break;
      case 'wave':
        hooks.onNotice({ kind: 'wave', wave: event.index + 1, waves: event.total, count: event.count });
        break;
      case 'resupply':
        hooks.onNotice({ kind: 'resupply', from: event.from?.name ?? null });
        break;
      case 'deck':
        hooks.onNotice({ kind: 'deck', ship: event.ship.name });
        break;
      case 'destroyed':
        if (event.craft === sim.player && this.phase === 'flying') hooks.onNotice({ kind: 'destroyed' });
        break;
      case 'respawned':
        hooks.onNotice(null);
        this.frame();
        break;
      case 'recalled':
        hooks.onNotice({ kind: 'recalled' });
        this.frame();
        break;
      case 'over':
      case 'mission-over':
        if (this.phase !== 'flying') break;
        hooks.onNotice(null);
        if (event.type === 'over') hooks.onResult(this.sortie.sector, this.sortie.difficulty, event.result);
        else hooks.onMission(event.result);
        if (!this.pilot) this.engagePilot(0.62, 'normal');
        this.setPhase('debrief');
        this.frame();
        break;
      default:
    }
  }

  /** Cut the camera to wherever this phase and view put it. */
  private frame(): void {
    const { rig } = this.stage;
    if (this.phase === 'hangar') rig.setShot(this.room!.shot);
    else if (!this.playing) rig.setShot(this.around(0.09));
    else if (this.opening > 0) rig.setShot({ ...this.around(-0.42), yaw: 3.6, pitch: 0.08 });
    else rig.setShot(this.viewShot());
  }

  /** Circling the player's ship. */
  private around(drift: number): Shot & { kind: 'orbit' } {
    const distance = Math.max(20, this.scene.player.craft.reach * 3.1);
    return { kind: 'orbit', distance, yaw: 2.6, pitch: 0.16, fov: 46, minDistance: distance * 0.7, maxDistance: distance * 1.5, drift };
  }

  private viewShot(): Shot {
    const c = this.sortie.ship.camera;
    if (this.settings.view === 'cockpit') return { kind: 'cockpit', eye: this.scene.player.model.cockpit, fov: c.cockpitFov };
    if (this.settings.view === 'cinema') return { ...this.around(0.16), yaw: 0.5, fov: 52 };
    return {
      kind: 'chase',
      offset: new Vector3().fromArray(c.chaseOffset),
      look: new Vector3().fromArray(c.chaseLook),
      fov: c.chaseFov,
      follow: 7,
      maxLag: 0.1,
    };
  }

  /** The interior is modelled round one pair of eyes, so move it to wherever this pilot sits. */
  private addCockpit(ship: ShipDef): void {
    const { stage } = this;
    const { livery } = factions.get(ship.faction);
    if (!this.cockpit) {
      const geometry = stage.models.cockpit(ship);
      if (!geometry) return;
      const material = stage.disposer.add(
        new ToonMaterial(stage.pipeline.shared, { livery, inkClass: 'fighter', panelScale: 0.6, panelLine: 0.006, objectId: 2 }),
      );
      this.cockpit = new Mesh(geometry, material);
      this.cockpit.frustumCulled = false;
    }
    (this.cockpit.material as ToonMaterial).setLivery(livery);
    this.cockpit.position.copy(this.scene.player.model.cockpit).sub(COCKPIT_EYE);
    this.scene.player.root.add(this.cockpit);
  }

  /** Pose everything the camera sees, without drawing it. */
  private present(alpha: number, dt: number): void {
    const { stage, scene } = this;
    const { player } = scene;
    const { flight } = player.craft;
    const inside = this.playing && this.settings.view === 'cockpit' && player.craft.alive && this.opening <= 0;
    scene.group.visible = true;
    if (this.room) this.room.group.visible = false;
    scene.present(alpha, dt, inside, this.phase !== 'title');
    player.exteriorVisible = !inside;
    if (this.cockpit) this.cockpit.visible = inside;
    stage.rig.update(dt, { position: player.position, quaternion: player.attitude, boost: flight.boostBlend }, false);
    stage.dust.mesh.visible = true;
    stage.dust.setVelocity(flight.velocity, flight.boostBlend);
  }

  private draw(alpha: number, frameDt: number): void {
    const { stage, scene } = this;
    const { pipeline } = stage;
    const still = this.phase === 'paused';
    const lag = still ? 0 : (alpha - 1) * this.loop.step;
    this.present(alpha, still ? 0 : frameDt);
    scene.sync(lag, stage.rig.camera.position);
    stage.effects.sync(lag);
    pipeline.shadows.setFocus(0, scene.player.position);
    pipeline.shadows.setFocus(1, scene.landmark);
    pipeline.speedLines = this.phase === 'title' ? 0 : Math.max(0, this.sim.player.flight.boostBlend - 0.25) * 0.9;
    pipeline.render(stage.rig.camera);
  }

  private drawHangar(frameDt: number): void {
    const { stage, room } = this;
    const { pipeline } = stage;
    this.scene.group.visible = false;
    stage.dust.mesh.visible = false;
    room!.group.visible = true;
    stage.effects.sync(0);
    const { camera } = stage.rig;
    const distance = camera.position.distanceTo(this.gaze);
    this.gaze.copy(room!.focus);
    this.gaze.addScaledVector(this.lateral.set(1, 0, 0).applyQuaternion(camera.quaternion), -this.aside.x * distance * camera.aspect * 0.5);
    this.gaze.addScaledVector(this.lateral.set(0, 1, 0).applyQuaternion(camera.quaternion), this.aside.y * distance);
    stage.rig.update(frameDt, { position: this.gaze, quaternion: room!.group.quaternion, boost: 0 }, false);
    pipeline.shadows.setFocus(0, room!.focus);
    pipeline.shadows.setFocus(1, room!.focus);
    pipeline.speedLines = 0;
    pipeline.render(stage.rig.camera);
  }
}
