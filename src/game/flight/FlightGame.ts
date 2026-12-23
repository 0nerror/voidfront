import { Color, Mesh, Quaternion, Vector3 } from 'three';
import { environments, factions, sectors, ships } from '@/data/registry';
import type { Action, SectorDef, ShipDef } from '@/data/schemas';
import type { Disposable } from '../core/Disposer';
import { GameLoop, type LoopClient } from '../core/GameLoop';
import { clamp, damp } from '../core/math';
import { PUFF_FIRE } from '../effects/EffectsSystem';
import { ShipVisual } from '../entities/ShipVisual';
import { AsteroidField } from '../environment/AsteroidField';
import { GATE_NEXT, NavGateVisuals } from '../environment/NavGateVisuals';
import { InputManager, type InputSettings } from '../input/InputManager';
import { neutralControls } from '../physics/FlightModel';
import type { Shot } from '../rendering/camera/CameraRig';
import { ToonMaterial } from '../rendering/materials/ToonMaterial';
import { buildSectorWorld } from '../world/buildSectorWorld';
import type { RockField } from '../world/RockField';
import { breathe, DEFAULT_STYLE, SpaceStage, type Progress, type StageOptions, type StageStats } from '../world/SpaceStage';
import { autoLevel } from './assists';
import { Autopilot } from './Autopilot';
import { FlightSim, type SimEvent } from './FlightSim';
import { createHudFrame, projectMark, type HudFrame } from './HudFrame';
import { poseOf, type Medal } from './NavCourse';

export type FlightPhase = 'title' | 'flying' | 'paused';
export type FlightView = 'chase' | 'cockpit';

export interface FlightSettings extends InputSettings {
  autoLevel: boolean;
  view: FlightView;
  shake: number;
  supersample: boolean;
}

export interface FlightNotice {
  kind: 'finish' | 'destroyed' | 'recalled';
  time?: number;
  medal?: Medal | null;
  record?: boolean;
}

export interface FlightHooks {
  onProgress: Progress;
  onPhase(phase: FlightPhase): void;
  onView(view: FlightView): void;
  onNotice(notice: FlightNotice | null): void;
  onBest(splits: number[]): void;
  onStats(stats: StageStats): void;
}

const SHIELD_TINT = new Color('#6fd8ff');
const SPARK_TINT = new Color('#ffb45a');
const NOSE_RANGE = 900;

/** Composition root of the flyable game. Owns the loop; React only calls its methods. */
export class FlightGame implements LoopClient, Disposable {
  readonly loop: GameLoop;
  readonly input: InputManager;
  readonly hud: HudFrame = createHudFrame();
  /** Called after each rendered frame, for a HUD that writes to the page directly. */
  onFrame: ((hud: HudFrame) => void) | null = null;
  readonly sim: FlightSim;
  private readonly stage: SpaceStage;
  private readonly ship: ShipDef;
  private readonly sector: SectorDef;
  private readonly controls = neutralControls();
  private readonly demo = new Autopilot(0.62);
  private phase: FlightPhase = 'title';
  private ready = false;
  private player!: ShipVisual;
  private cockpit: Mesh | null = null;
  private rocks!: RockField;
  private asteroids!: AsteroidField;
  private gates!: NavGateVisuals;
  private lean = 0;
  private scripted = false;
  private pilot: Autopilot | null = null;
  private readonly capital = new Vector3();
  private readonly position = new Vector3();
  private readonly attitude = new Quaternion();
  private readonly roll = new Quaternion();
  private readonly v = new Vector3();

  constructor(
    canvas: HTMLCanvasElement,
    sectorId: string,
    shipId: string,
    private settings: FlightSettings,
    best: number[] | null,
    private readonly hooks: FlightHooks,
    options: StageOptions = {},
  ) {
    this.sector = sectors.get(sectorId);
    this.ship = ships.get(shipId);
    this.sim = new FlightSim(this.ship, this.sector);
    if (best?.length === this.sim.gates.length) this.sim.course.best = best;
    this.stage = new SpaceStage(canvas, environments.get(this.sector.environment), options);
    this.input = new InputManager(canvas, settings, { onAction: (a) => this.act(a), onInterrupted: () => this.pause() });
    this.loop = new GameLoop(this);
  }

  async load(): Promise<void> {
    const { stage, sector, ship, hooks } = this;
    const { shared, world } = stage.pipeline;
    const hostile = sector.ships[0] ? ships.get(sector.ships[0].ship).faction : ship.faction;
    if (!(await stage.load({ debris: hostile, missile: ship.faction }, (f, label) => hooks.onProgress(f * 0.5, label)))) return;

    hooks.onProgress(0.55, 'Laying down hulls');
    await breathe();
    const faction = factions.get(ship.faction);
    const model = await stage.models.load(ship);
    const placed = await Promise.all(sector.ships.map((s) => stage.models.load(ships.get(s.ship))));
    if (stage.disposed) return;
    this.player = stage.disposer.add(new ShipVisual(shared, ship, model, faction, { objectId: 1 }));
    world.add(this.player.root);
    this.addCockpit();
    sector.ships.forEach((s, i) => {
      const def = ships.get(s.ship);
      const visual = stage.disposer.add(new ShipVisual(shared, def, placed[i]!, factions.get(def.faction), { objectId: 16 + i }));
      visual.root.position.fromArray(s.position);
      visual.root.quaternion.copy(poseOf(s.rotationDeg));
      visual.setEngines(s.throttle, 0);
      world.add(visual.root);
      if (i === 0) this.capital.copy(visual.root.position);
    });

    hooks.onProgress(0.75, 'Charting the belt');
    await breathe();
    if (stage.disposed) return;
    this.rocks = stage.disposer.add(buildSectorWorld(this.sim, (s) => placed[sector.ships.indexOf(s)]!));
    this.asteroids = stage.disposer.add(new AsteroidField(shared, environments.get(sector.environment).asteroids.rock, this.rocks));
    this.gates = stage.disposer.add(new NavGateVisuals(shared, this.sim.gates));
    world.add(this.asteroids.group, this.gates.group);

    hooks.onProgress(0.92, 'Warming the shaders');
    await breathe();
    if (stage.disposed) return;
    stage.applyLighting(sector.lighting);
    stage.applyStyle(DEFAULT_STYLE);
    this.ready = true;
    this.apply(this.settings);
    stage.primeEffects(this.sim.flight.position);
    if (this.cockpit) this.cockpit.visible = true;
    this.render(1, 0);
    stage.effects.clear();
    this.enterTitle();
    hooks.onProgress(1, 'Ready');
  }

  // ------------------------------------------------------------------ controls

  apply(settings: FlightSettings): void {
    const view = this.settings.view;
    this.settings = settings;
    this.input.configure(settings);
    this.stage.rig.shakeScale = settings.shake;
    this.stage.setQuality(settings.supersample ? 1.5 : 1);
    if (this.ready && settings.view !== view && this.phase !== 'title') this.frame();
  }

  resize(width: number, height: number, dpr: number): void {
    this.stage.resize(width, height, dpr);
  }

  /** Take the controls at the start line. */
  fly(): void {
    if (!this.ready) return;
    this.sim.restart();
    this.stage.effects.clear();
    this.input.lever = 0.6;
    this.hooks.onNotice(null);
    this.setPhase('flying');
    this.frame();
  }

  pause(): void {
    if (this.phase === 'flying') this.setPhase('paused');
  }

  resume(): void {
    if (this.phase === 'paused') this.setPhase('flying');
  }

  /** Back to the title, where the autopilot flies the course behind the menu. */
  enterTitle(): void {
    this.sim.restart();
    this.stage.effects.clear();
    this.hooks.onNotice(null);
    this.setPhase('title');
    this.frame();
  }

  /** Deterministic still for art review and tests: the autopilot flies for `seconds`. */
  still(seconds: number, view: FlightView, nerve = 0.8): void {
    this.scripted = true;
    this.settings = { ...this.settings, view };
    this.fly();
    this.pilot = new Autopilot(nerve);
    for (let t = 0; t < seconds; t += this.loop.step) {
      this.fixedUpdate(this.loop.step);
      this.present(1, this.loop.step);
    }
    this.render(1, 0);
    this.pilot = null;
  }

  // ---------------------------------------------------------------- loop client

  fixedUpdate(dt: number): void {
    if (!this.ready || this.phase === 'paused') return;
    const { sim, controls } = this;
    this.stage.pipeline.shared.frame.uTime.value += dt;
    const auto = this.phase === 'title' ? this.demo : this.pilot;
    if (auto) auto.steer(sim.flight, sim.gates[sim.course.next]!.position, controls);
    else {
      this.input.sample(controls, dt);
      if (this.settings.autoLevel) autoLevel(controls, sim.flight.quaternion);
    }
    sim.step(controls, dt);
    for (const event of sim.drain()) this.react(event);
    this.rocks.update(dt, sim.flight.position);
    this.stage.effects.update(dt);
    this.stage.backdrop.update(dt);
  }

  render(alpha: number, frameDt: number): void {
    if (!this.ready) return;
    if (!this.scripted) this.input.poll();
    const { stage, phase } = this;
    const { pipeline } = stage;
    this.present(alpha, phase === 'paused' ? 0 : frameDt);
    this.asteroids.sync();
    stage.effects.sync(phase === 'paused' ? 0 : (alpha - 1) * this.loop.step);
    pipeline.shadows.setFocus(0, this.position);
    pipeline.shadows.setFocus(1, this.capital);
    pipeline.speedLines = phase === 'title' ? 0 : Math.max(0, this.sim.flight.boostBlend - 0.25) * 0.9;
    pipeline.render(stage.rig.camera);
    if (phase !== 'title') this.updateHud(alpha);
    const stats = stage.track(frameDt);
    if (stats) this.hooks.onStats(stats);
  }

  dispose(): void {
    this.loop.stop();
    this.input.dispose();
    this.stage.dispose();
  }

  // -------------------------------------------------------------------- private

  private setPhase(phase: FlightPhase): void {
    this.phase = phase;
    if (!this.scripted) this.input.setFlying(phase === 'flying');
    this.hooks.onPhase(phase);
  }

  private act(action: Action): void {
    if (this.phase === 'title') return;
    if (action === 'pause') {
      if (this.phase === 'paused') this.resume();
      else this.pause();
    } else if (this.phase !== 'flying') return;
    else if (action === 'toggleView') this.hooks.onView(this.settings.view === 'chase' ? 'cockpit' : 'chase');
    else if (action === 'restart') this.fly();
  }

  /** Cut the camera to wherever this phase and view put it. */
  private frame(): void {
    this.stage.rig.setShot(this.phase === 'title' ? TITLE_SHOT : this.viewShot());
  }

  private viewShot(): Shot {
    const c = this.ship.camera;
    if (this.settings.view === 'cockpit') return { kind: 'cockpit', eye: this.player.model.cockpit, fov: c.cockpitFov };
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
    this.player.root.add(this.cockpit);
  }

  private react(event: SimEvent): void {
    const { effects, rig } = this.stage;
    const { flight, course, gates } = this.sim;
    if (this.phase === 'title') {
      if (event.type === 'finish') this.sim.course.reset();
      if (event.type === 'respawned') this.frame();
      return;
    }
    switch (event.type) {
      case 'gate': {
        const gate = gates[event.index]!;
        effects.burst(gate.position, 1, gate.radius * 0.95, gate.radius * 1.5, 0.45, GATE_NEXT, 0.8, gate.normal);
        break;
      }
      case 'finish':
        if (event.record && course.best && !this.scripted) this.hooks.onBest(course.best);
        this.hooks.onNotice({ kind: 'finish', time: event.time, medal: event.medal, record: event.record });
        break;
      case 'impact': {
        const force = clamp(event.speed / 90, 0, 1);
        rig.addTrauma(0.2 + force * 0.6);
        effects.burst(event.point, 0, 1 + force * 2, 3 + force * 6, 0.18, SPARK_TINT, 1);
        if (event.shielded) effects.burst(flight.position, 1, 5, 12, 0.35, SHIELD_TINT, 0.8, event.normal);
        for (let i = 0; i < 3 + force * 8; i++) {
          this.v.randomDirection().multiplyScalar(4 + force * 14).addScaledVector(event.normal, 6);
          effects.puff(PUFF_FIRE, event.point, this.v, 0.3, 0.6 + force, 0.5 + force * 0.4, 0.8);
        }
        break;
      }
      case 'destroyed':
        effects.explosion(event.position, 9, undefined, event.velocity.multiplyScalar(0.12));
        rig.addTrauma(1);
        this.hooks.onNotice({ kind: 'destroyed' });
        break;
      case 'respawned':
        this.hooks.onNotice(null);
        this.frame();
        break;
      case 'recalled':
        this.hooks.onNotice({ kind: 'recalled' });
        this.frame();
        break;
    }
  }

  /** Pose everything the camera sees, without drawing it. */
  private present(alpha: number, dt: number): void {
    const { sim, stage, player } = this;
    const { flight } = sim;
    const inside = this.phase !== 'title' && this.settings.view === 'cockpit' && sim.alive;
    this.position.lerpVectors(sim.previous.position, flight.position, alpha);
    this.attitude.slerpQuaternions(sim.previous.quaternion, flight.quaternion, alpha);
    // Show the airframe leaning into yaw. Looks only: the simulation never sees it.
    this.lean = inside ? 0 : damp(this.lean, clamp(flight.angularVelocity.y * 0.42, -0.4, 0.4), 6, dt);
    player.root.position.copy(this.position);
    player.root.quaternion.copy(this.attitude).multiply(this.roll.setFromAxisAngle(this.v.set(0, 0, 1), this.lean));
    player.root.visible = sim.alive;
    player.exteriorVisible = !inside;
    player.setEngines(flight.thrust, flight.boostBlend);
    if (this.cockpit) this.cockpit.visible = inside;
    stage.rig.update(dt, { position: this.position, quaternion: this.attitude, boost: flight.boostBlend }, false);
    stage.dust.setVelocity(flight.velocity, flight.boostBlend);
    this.gates.group.visible = this.phase !== 'title';
    this.gates.update(sim.course.next, dt);
  }

  private updateHud(alpha: number): void {
    const { hud, sim, input, controls } = this;
    const { flight, course } = sim;
    const { camera } = this.stage.rig;
    hud.speed = flight.speed;
    hud.throttle = controls.throttle;
    hud.boost = flight.boostCharge;
    hud.boosting = flight.boosting;
    hud.gliding = controls.glide;
    hud.shield = sim.shield / this.ship.durability.shield;
    hud.hull = sim.hull / this.ship.durability.hull;
    hud.alive = sim.alive;
    hud.outOfBounds = sim.outOfBounds;
    projectMark(flight.getForward(this.v).multiplyScalar(NOSE_RANGE).add(this.position), camera, hud.nose);
    projectMark(this.v.copy(flight.velocity).setLength(NOSE_RANGE).add(this.position), camera, hud.drift);
    const gate = sim.gates[course.next]!;
    projectMark(gate.position, camera, hud.gate);
    hud.gateDistance = gate.position.distanceTo(this.position);
    hud.stick.x = input.stick.x;
    hud.stick.y = input.stick.y;
    hud.stick.shown = input.showsStick;
    hud.course.state = course.state;
    hud.course.elapsed = course.elapsed + (course.state === 'running' && this.phase === 'flying' ? alpha * this.loop.step : 0);
    hud.course.next = course.next;
    hud.course.total = sim.gates.length;
    hud.course.delta = course.delta;
    this.onFrame?.(hud);
  }
}

const TITLE_SHOT: Shot = { kind: 'orbit', distance: 27, yaw: 2.6, pitch: 0.16, fov: 46, minDistance: 20, maxDistance: 40, drift: 0.09 };
