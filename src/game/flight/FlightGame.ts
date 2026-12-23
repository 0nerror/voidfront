import { Mesh, Vector3 } from 'three';
import { difficulties, doctrines, environments, factions, sectors, ships } from '@/data/registry';
import type { Action, ShipDef } from '@/data/schemas';
import { FighterBrain } from '../ai/FighterBrain';
import { AudioDirector } from '../audio/AudioDirector';
import { neutralPilot } from '../combat/Craft';
import type { EncounterResult, SimEvent } from '../combat/events';
import type { Disposable } from '../core/Disposer';
import { GameLoop, type LoopClient } from '../core/GameLoop';
import { Random } from '../core/random';
import { InputManager, type InputSettings } from '../input/InputManager';
import type { ShipModel } from '../models/ShipModel';
import type { Shot } from '../rendering/camera/CameraRig';
import { ToonMaterial } from '../rendering/materials/ToonMaterial';
import { SectorScene, shipsIn } from '../sector/SectorScene';
import { breathe, DEFAULT_STYLE, SpaceStage, type Progress, type StageOptions, type StageStats } from '../world/SpaceStage';
import { autoLevel } from './assists';
import { Autopilot } from './Autopilot';
import type { HudFrame } from './HudFrame';
import { HudWriter } from './HudWriter';
import type { Medal } from './NavCourse';

export type FlightPhase = 'title' | 'flying' | 'paused' | 'debrief';
export type FlightView = 'chase' | 'cockpit';

export interface FlightSettings extends InputSettings {
  autoLevel: boolean;
  view: FlightView;
  shake: number;
  supersample: boolean;
  /** 0..1 */
  volume: number;
  /** Difficulty id. Takes effect at the next launch. */
  difficulty: string;
}

export type FlightNotice =
  | { kind: 'finish'; time: number; medal: Medal | null; record: boolean }
  | { kind: 'wave'; wave: number; waves: number; count: number }
  | { kind: 'destroyed' | 'recalled' | 'resupply' };

export interface FlightHooks {
  onProgress: Progress;
  onPhase(phase: FlightPhase): void;
  onView(view: FlightView): void;
  onNotice(notice: FlightNotice | null): void;
  /** A new best course run in this sector, as split times. */
  onBest(sector: string, splits: number[]): void;
  /** A fight ended. */
  onResult(sector: string, difficulty: string, result: EncounterResult): void;
  onStats(stats: StageStats): void;
}

const DEMO_DOCTRINE = 'terran-wing';

/** Composition root of the flyable game. Owns the loop; React only calls its methods. */
export class FlightGame implements LoopClient, Disposable {
  readonly loop: GameLoop;
  readonly input: InputManager;
  /** Called after each rendered frame, for a HUD that writes to the page directly. */
  onFrame: ((hud: HudFrame) => void) | null = null;
  readonly audio = new AudioDirector();
  private readonly writer = new HudWriter();
  private readonly stage: SpaceStage;
  private readonly ship: ShipDef;
  private readonly controls = neutralPilot();
  private readonly scenes = new Map<string, SectorScene>();
  private scene!: SectorScene;
  private phase: FlightPhase = 'title';
  private ready = false;
  private cockpit: Mesh | null = null;
  private scripted = false;
  private racer: Autopilot | null = new Autopilot(0.62);
  private fighter: FighterBrain | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    /** Sectors to load. They share one environment, so changing between them is instant. */
    private readonly sectorIds: readonly string[],
    private selected: string,
    shipId: string,
    private settings: FlightSettings,
    private readonly best: Readonly<Record<string, number[]>>,
    private readonly hooks: FlightHooks,
    options: StageOptions = {},
  ) {
    this.ship = ships.get(shipId);
    this.stage = new SpaceStage(canvas, environments.get(sectors.get(selected).environment), options);
    this.input = new InputManager(canvas, settings, { onAction: (a) => this.act(a), onInterrupted: () => this.pause() });
    this.loop = new GameLoop(this);
  }

  get sim(): SectorScene['sim'] {
    return this.scene.sim;
  }

  get hud(): HudFrame {
    return this.writer.frame;
  }

  async load(): Promise<void> {
    const { stage, ship, hooks } = this;
    const defs = this.sectorIds.map((id) => sectors.get(id));
    const others = [...new Set(defs.flatMap(shipsIn))];
    const hostile = others[0]?.faction ?? ship.faction;
    if (!(await stage.load({ debris: hostile, missile: ship.faction }, (f, label) => hooks.onProgress(f * 0.5, label)))) return;

    hooks.onProgress(0.55, 'Laying down hulls');
    await breathe();
    const models = new Map<string, ShipModel>();
    for (const def of [ship, ...others]) models.set(def.id, await stage.models.load(def));
    if (stage.disposed) return;
    this.addCockpit();
    for (const [i, def] of defs.entries()) {
      hooks.onProgress(0.65 + (0.25 * i) / defs.length, `Charting the ${def.name.toLowerCase()}`);
      await breathe();
      if (stage.disposed) return;
      const scene = stage.disposer.add(new SectorScene(stage, def, ship, models, difficulties.get(this.settings.difficulty)));
      const best = this.best[def.id];
      if (scene.sim.course && best?.length === scene.sim.gates.length) scene.sim.course.best = best;
      this.scenes.set(def.id, scene);
      stage.pipeline.world.add(scene.group);
    }

    hooks.onProgress(0.92, 'Warming the shaders');
    await breathe();
    if (stage.disposed) return;
    stage.applyStyle(DEFAULT_STYLE);
    this.ready = true;
    this.apply(this.settings);
    // Draw every scene once with everything showing, so nothing compiles mid-fight
    for (const id of [...this.sectorIds.filter((s) => s !== this.selected), this.selected]) {
      this.show(id);
      const { position, quaternion } = this.sim.player.flight;
      for (const c of this.sim.crafts) c.place(position.clone().setY(position.y + c.id * 8), quaternion.clone(), 0);
      stage.primeEffects(position);
      if (this.cockpit) this.cockpit.visible = true;
      this.draw(1, 0);
    }
    this.enterTitle();
    hooks.onProgress(1, 'Ready');
  }

  // ------------------------------------------------------------------ controls

  apply(settings: FlightSettings): void {
    const view = this.settings.view;
    this.settings = settings;
    this.input.configure(settings);
    this.audio.volume = settings.volume;
    this.stage.rig.shakeScale = settings.shake;
    this.stage.setQuality(settings.supersample ? 1.5 : 1);
    if (this.ready && settings.view !== view && this.playing) this.frame();
  }

  resize(width: number, height: number, dpr: number): void {
    this.stage.resize(width, height, dpr);
  }

  /** Choose which sector the title shows and Fly starts. */
  select(sectorId: string): void {
    if (!this.ready || this.phase !== 'title' || sectorId === this.selected) return;
    this.show(sectorId);
    this.enterTitle();
  }

  /** Take the controls at the start line. */
  fly(): void {
    if (!this.ready) return;
    this.audio.unlock();
    this.begin(this.settings.difficulty);
    this.racer = this.fighter = null;
    this.input.lever = 0.6;
    this.setPhase('flying');
    this.frame();
  }

  pause(): void {
    if (this.phase === 'flying') this.setPhase('paused');
  }

  resume(): void {
    if (this.phase === 'paused') this.setPhase('flying');
  }

  /** Back to the title, where the computer flies behind the menu. */
  enterTitle(): void {
    this.begin('normal');
    this.engagePilot(0.62, 'elite');
    this.setPhase('title');
    this.frame();
  }

  /** Deterministic still for art review and tests: the computer flies for `seconds`. */
  still(seconds: number, view: FlightView, nerve = 0.8, sectorId = this.selected): void {
    this.scripted = true;
    this.settings = { ...this.settings, view };
    if (sectorId !== this.selected) this.show(sectorId);
    this.fly();
    this.engagePilot(nerve, 'elite');
    for (let t = 0; t < seconds; t += this.loop.step) {
      this.fixedUpdate(this.loop.step);
      this.present(1, this.loop.step);
    }
    this.render(1, this.loop.step);
  }

  // ---------------------------------------------------------------- loop client

  fixedUpdate(dt: number): void {
    if (!this.ready || this.phase === 'paused') return;
    const { sim, controls, stage } = this;
    stage.pipeline.shared.frame.uTime.value += dt;
    if (this.fighter) {
      this.fighter.think(dt, sim.world, sim.sector.boundary);
      Object.assign(controls, sim.player.controls);
    } else if (this.racer && sim.course) {
      Object.assign(controls, neutralPilot());
      this.racer.steer(sim.player.flight, sim.gates[sim.course.next]!.position, controls);
    } else {
      this.input.sample(controls, dt);
      if (this.settings.autoLevel) autoLevel(controls, sim.player.flight.quaternion);
    }
    for (const event of this.scene.step(controls, dt)) this.react(event);
    stage.effects.update(dt);
    stage.backdrop.update(dt);
  }

  render(alpha: number, frameDt: number): void {
    if (!this.ready) return;
    if (!this.scripted) this.input.poll();
    this.draw(alpha, frameDt);
    const { rig } = this.stage;
    this.audio.update(frameDt, this.sim, rig.camera.position, rig.camera.quaternion, this.phase === 'flying');
    if (this.playing) {
      this.writer.write(this.scene, this.input, rig.camera, frameDt, this.phase === 'flying' ? alpha * this.loop.step : 0);
      this.onFrame?.(this.hud);
    }
    const stats = this.stage.track(frameDt);
    if (stats) this.hooks.onStats(stats);
  }

  dispose(): void {
    this.loop.stop();
    this.input.dispose();
    this.audio.dispose();
    this.stage.dispose();
  }

  // -------------------------------------------------------------------- private

  /** In the pilot's seat, whether or not time is moving. */
  private get playing(): boolean {
    return this.phase === 'flying' || this.phase === 'paused';
  }

  private setPhase(phase: FlightPhase): void {
    this.phase = phase;
    this.audio.silent = phase === 'title' || phase === 'paused';
    if (!this.scripted) this.input.setFlying(phase === 'flying');
    this.hooks.onPhase(phase);
  }

  /** Make one sector the visible, running one. */
  private show(sectorId: string): void {
    this.selected = sectorId;
    for (const [id, scene] of this.scenes) scene.group.visible = id === sectorId;
    this.scene = this.scenes.get(sectorId)!;
    this.stage.applyLighting(this.scene.sector.lighting);
    if (this.cockpit) this.scene.player.root.add(this.cockpit);
  }

  private begin(difficulty: string): void {
    this.sim.restart(difficulties.get(difficulty));
    this.stage.effects.clear();
    this.hooks.onNotice(null);
  }

  /** Hand the player's ship to the computer. */
  private engagePilot(nerve: number, skill: string): void {
    this.racer = this.fighter = null;
    if (this.sim.course) this.racer = new Autopilot(nerve);
    else {
      this.fighter = new FighterBrain(this.sim.player, doctrines.get(DEMO_DOCTRINE), difficulties.get(skill), new Random(9));
      this.fighter.cleared = true;
    }
  }

  private act(action: Action): void {
    const { sim } = this;
    if (this.phase === 'title') return;
    if (action === 'pause') {
      if (this.phase === 'paused') this.resume();
      else this.pause();
    } else if (action === 'restart' && this.phase === 'debrief') this.fly();
    else if (this.phase !== 'flying') return;
    else if (action === 'toggleView') this.hooks.onView(this.settings.view === 'chase' ? 'cockpit' : 'chase');
    else if (action === 'restart') this.fly();
    else if (action === 'cycleSecondary') sim.player.arms.cycle();
    else if (action === 'targetAhead') sim.targetAhead();
    else if (action === 'targetNext') sim.targetNext();
  }

  private react(event: SimEvent): void {
    const { sim, hooks } = this;
    if (this.phase === 'title') {
      if (event.type === 'finish') sim.course?.reset();
      if (event.type === 'respawned') this.frame();
      if (event.type === 'over') this.enterTitle();
      return;
    }
    this.audio.react(event, sim);
    this.writer.note(event, this.scene);
    switch (event.type) {
      case 'finish':
        if (event.record && sim.course?.best && !this.scripted) hooks.onBest(this.selected, sim.course.best);
        hooks.onNotice({ kind: 'finish', time: event.time, medal: event.medal, record: event.record });
        break;
      case 'wave':
        hooks.onNotice({ kind: 'wave', wave: event.index + 1, waves: event.total, count: event.count });
        break;
      case 'resupply':
        hooks.onNotice({ kind: 'resupply' });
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
        if (this.phase !== 'flying') break;
        hooks.onNotice(null);
        if (this.scripted) break;
        hooks.onResult(this.selected, this.settings.difficulty, event.result);
        this.engagePilot(0.62, 'normal');
        this.setPhase('debrief');
        this.frame();
        break;
      default:
    }
  }

  /** Cut the camera to wherever this phase and view put it. */
  private frame(): void {
    this.stage.rig.setShot(this.playing ? this.viewShot() : ORBIT);
  }

  private viewShot(): Shot {
    const c = this.ship.camera;
    if (this.settings.view === 'cockpit') return { kind: 'cockpit', eye: this.scene.player.model.cockpit, fov: c.cockpitFov };
    return {
      kind: 'chase',
      offset: new Vector3().fromArray(c.chaseOffset),
      look: new Vector3().fromArray(c.chaseLook),
      fov: c.chaseFov,
      follow: 7,
      maxLag: 0.1,
    };
  }

  private addCockpit(): void {
    const { stage, ship } = this;
    const geometry = stage.models.cockpit(ship);
    if (!geometry) return;
    const material = new ToonMaterial(stage.pipeline.shared, {
      livery: factions.get(ship.faction).livery,
      inkClass: 'fighter',
      panelScale: 0.6,
      panelLine: 0.006,
      objectId: 2,
    });
    stage.disposer.add(geometry);
    stage.disposer.add(material);
    this.cockpit = new Mesh(geometry, material);
    this.cockpit.frustumCulled = false;
  }

  /** Pose everything the camera sees, without drawing it. */
  private present(alpha: number, dt: number): void {
    const { stage, scene } = this;
    const { player } = scene;
    const { flight } = player.craft;
    const inside = this.playing && this.settings.view === 'cockpit' && player.craft.alive;
    scene.present(alpha, dt, inside, this.phase !== 'title');
    player.exteriorVisible = !inside;
    if (this.cockpit) this.cockpit.visible = inside;
    stage.rig.update(dt, { position: player.position, quaternion: player.attitude, boost: flight.boostBlend }, false);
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
}

const ORBIT: Shot = { kind: 'orbit', distance: 27, yaw: 2.6, pitch: 0.16, fov: 46, minDistance: 20, maxDistance: 40, drift: 0.09 };
