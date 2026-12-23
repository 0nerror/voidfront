import { Quaternion, Vector3 } from 'three';
import { environments, factions, labShots, lightingPresets, ships } from '@/data/registry';
import type { LabShotDef } from '@/data/schemas';
import type { Disposable } from '../core/Disposer';
import { Disposer } from '../core/Disposer';
import { GameLoop, type LoopClient } from '../core/GameLoop';
import { dampQuat, dampVec } from '../core/math';
import { EffectsSystem } from '../effects/EffectsSystem';
import { ShipVisual } from '../entities/ShipVisual';
import { AsteroidField } from '../environment/AsteroidField';
import { Backdrop } from '../environment/Backdrop';
import { NebulaBaker } from '../environment/NebulaBaker';
import { SpaceDust } from '../environment/SpaceDust';
import { ModelLibrary } from '../models/ModelLibrary';
import { AdaptiveResolution } from '../rendering/AdaptiveResolution';
import { CameraRig, type Shot } from '../rendering/camera/CameraRig';
import { RenderPipeline } from '../rendering/RenderPipeline';
import { DemoFlight } from './DemoFlight';
import { Skirmish } from './Skirmish';

export interface LabSettings {
  shot: string;
  lighting: string;
  livery: string;
  outline: number;
  halftone: number;
  bloom: number;
  paper: boolean;
  inkOnly: boolean;
  paused: boolean;
  supersample: boolean;
}

export interface LabStats {
  fps: number;
  drawCalls: number;
  triangles: number;
  width: number;
  height: number;
}

export interface LabHooks {
  onProgress(fraction: number, label: string): void;
  onStats(stats: LabStats): void;
}

interface Wingman {
  ship: ShipVisual;
  slot: Vector3;
  position: Vector3;
  previous: { position: Vector3; quaternion: Quaternion };
  quaternion: Quaternion;
  phase: number;
}

const CAPITAL_POSITION = new Vector3(-330, 92, -1080);

/** Composition root of the graphics test scene. Owns the loop and every system in it. */
export class GraphicsLab implements LoopClient, Disposable {
  readonly loop: GameLoop;
  private readonly pipeline: RenderPipeline;
  private readonly rig = new CameraRig();
  private readonly flight = new DemoFlight();
  private readonly models = new ModelLibrary();
  private readonly adaptive = new AdaptiveResolution();
  private readonly disposer = new Disposer();
  private readonly environment = environments.get('shattered-gate');
  private settings: LabSettings;
  private shot: LabShotDef;
  private ready = false;
  private disposed = false;
  private dragging = false;
  private player!: ShipVisual;
  private capital!: ShipVisual;
  private wingmen: Wingman[] = [];
  private effects!: EffectsSystem;
  private skirmish!: Skirmish;
  private backdrop!: Backdrop;
  private asteroids!: AsteroidField;
  private dust!: SpaceDust;
  private readonly viewport = { width: 1280, height: 720, dpr: 1 };
  private readonly fpsWindow = { time: 0, frames: 0 };
  private readonly nose = new Vector3();
  private readonly v = new Vector3();

  constructor(
    canvas: HTMLCanvasElement,
    settings: LabSettings,
    private readonly hooks: LabHooks,
    private readonly options: { nebulaSize?: number; shadowSize?: number; adaptive?: boolean } = {},
  ) {
    this.settings = { ...settings };
    this.shot = labShots.get(settings.shot);
    this.pipeline = new RenderPipeline(canvas, options.shadowSize ?? 2048);
    this.loop = new GameLoop(this);
  }

  /** Build everything, yielding between heavy steps so the page stays responsive. */
  async load(): Promise<void> {
    const { shared, renderer, world, backdrop } = this.pipeline;
    const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

    const baker = this.disposer.add(new NebulaBaker(this.environment.nebula, this.options.nebulaSize ?? 1536));
    while (!baker.done) {
      this.hooks.onProgress(baker.progress * 0.5, 'Painting the nebula');
      await breathe();
      if (this.disposed) return;
      baker.bakeNextFace(renderer);
    }
    shared.sky.uSkyCube.value = baker.target.texture;

    this.hooks.onProgress(0.55, 'Laying down hulls');
    await breathe();
    const halberd = ships.get('tcn-halberd');
    const basilarch = ships.get('vdm-basilarch');
    const [halberdModel, basilarchModel] = await Promise.all([this.models.load(halberd), this.models.load(basilarch)]);
    if (this.disposed) return;
    const terran = factions.get(halberd.faction);
    const veyr = factions.get(basilarch.faction);

    this.player = this.disposer.add(new ShipVisual(shared, halberd, halberdModel, factions.get(this.settings.livery), { objectId: 1 }));
    world.add(this.player.root);
    this.wingmen = [
      [new Vector3(-23, -3.5, 19), 1.3],
      [new Vector3(27, 5, 34), 4.1],
    ].map(([slot, phase], i) => {
      const ship = this.disposer.add(new ShipVisual(shared, halberd, halberdModel, terran, { objectId: 2 + i }));
      world.add(ship.root);
      return {
        ship,
        slot: slot as Vector3,
        phase: phase as number,
        position: new Vector3(),
        quaternion: new Quaternion(),
        previous: { position: new Vector3(), quaternion: new Quaternion() },
      };
    });
    this.capital = this.disposer.add(new ShipVisual(shared, basilarch, basilarchModel, veyr, { objectId: 5 }));
    this.capital.root.position.copy(CAPITAL_POSITION);
    this.capital.root.rotation.set(0.05, Math.PI * 0.8, 0.07);
    this.capital.setEngines(0.55, 0);
    world.add(this.capital.root);

    this.hooks.onProgress(0.75, 'Charting the belt');
    await breathe();
    this.backdrop = this.disposer.add(new Backdrop(shared, this.environment, factions.get('ancient').livery));
    backdrop.add(this.backdrop.group);
    // Keep the opening view of the Gate and planet unobstructed
    const sightline = [220, 340, 480, 660, 900].flatMap((d) => [
      { c: new Vector3(-0.25 * d, 0.08 * d, 700 - d), r: 40 + d * 0.16 },
      { c: new Vector3(0.52 * d, -0.22 * d, 700 - d), r: 20 + d * 0.13 },
    ]);
    this.asteroids = this.disposer.add(
      new AsteroidField(shared, this.environment.asteroids, {
        path: this.flight.path,
        radius: 48,
        spheres: [{ c: CAPITAL_POSITION, r: 430 }, ...sightline],
      }),
    );
    world.add(this.asteroids.group);
    this.dust = this.disposer.add(new SpaceDust(shared, this.environment.dust));
    world.add(this.dust.mesh);
    this.effects = this.disposer.add(new EffectsSystem(shared, veyr.livery, terran.livery));
    world.add(this.effects.group);
    this.skirmish = new Skirmish(this.effects, [this.player, ...this.wingmen.map((w) => w.ship)], this.capital, {
      friendly: terran.engine.mid,
      hostile: veyr.engine.outer,
    });

    this.ready = true;
    this.applyAll();
    this.resize(this.viewport.width, this.viewport.height, this.viewport.dpr);
    this.hooks.onProgress(0.92, 'Warming the shaders');
    await breathe();
    if (this.disposed) return;
    this.primeShaders();
    this.hooks.onProgress(1, 'Ready');
  }

  // ------------------------------------------------------------------ controls

  apply(next: LabSettings): void {
    const before = this.settings;
    this.settings = { ...next };
    if (!this.ready) return;
    if (next.shot !== before.shot) this.stage(labShots.get(next.shot));
    if (next.lighting !== before.lighting) this.applyLighting();
    if (next.livery !== before.livery) this.player.setFaction(factions.get(next.livery));
    if (next.supersample !== before.supersample) this.resize(this.viewport.width, this.viewport.height, this.viewport.dpr);
    this.applyStyle();
  }

  resize(width: number, height: number, dpr: number): void {
    Object.assign(this.viewport, { width, height, dpr });
    const quality = this.settings.supersample ? 1.5 : 1;
    const adaptive = this.options.adaptive === false ? 1 : this.adaptive.scale;
    this.pipeline.setSize(width, height, Math.min(dpr, 2), quality * adaptive);
    this.rig.setAspect(width / height);
  }

  drag(dx: number, dy: number): void {
    this.rig.rotateBy(dx * 0.0052, dy * 0.0046);
  }

  set isDragging(v: boolean) {
    this.dragging = v;
  }

  zoom(factor: number): void {
    this.rig.zoomBy(factor);
  }

  setBoost(held: boolean): void {
    this.flight.boostHeld = held;
  }

  launchMissile(): void {
    if (!this.ready) return;
    const pylons = this.player.hardpoints('missile');
    for (const h of [pylons[0], pylons[2]]) {
      if (!h) continue;
      const p = new Vector3();
      const d = new Vector3();
      this.player.muzzle(h, p, d);
      this.effects.missile(p, d.multiplyScalar(45).add(this.flight.velocity), 2.1);
    }
  }

  detonate(): void {
    if (!this.ready) return;
    if (this.shot.subject === 'capital') {
      const m = this.capital.root.matrixWorld;
      this.effects.chainExplosion(new Vector3(-70, 45, -190).applyMatrix4(m), new Vector3(60, 60, 220).applyMatrix4(m), 34, 12, 2.6);
      return;
    }
    // Place it in view, beyond the subject, matching its motion so it can be studied
    const cam = this.rig.camera;
    const forward = cam.getWorldDirection(new Vector3());
    const right = new Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const at = this.player.root.position.clone().addScaledVector(forward, 34).addScaledVector(right, 13);
    this.effects.explosion(at, 6.5, undefined, this.flight.velocity.clone());
    this.rig.addTrauma(0.75);
  }

  /** Deterministic still: reset the shot, simulate `seconds`, draw once. */
  still(seconds: number): void {
    this.stage(this.shot);
    this.loop.fastForward(seconds);
    this.render(1, 1 / 60);
    this.render(1, 1 / 60);
  }

  // ---------------------------------------------------------------- loop client

  fixedUpdate(dt: number): void {
    if (!this.ready || this.settings.paused) return;
    this.pipeline.shared.frame.uTime.value += dt;
    this.flight.fixedUpdate(dt);
    this.player.velocity.copy(this.flight.velocity);
    this.player.root.position.copy(this.flight.position);
    this.player.root.quaternion.copy(this.flight.quaternion);
    for (const w of this.wingmen) this.updateWingman(w, dt, false);
    this.skirmish.update(dt);
    this.effects.update(dt);
    this.asteroids.update(dt, this.flight.position);
    this.backdrop.update(dt);
  }

  render(alpha: number, frameDt: number): void {
    if (!this.ready) return;
    const { flight, player, pipeline } = this;
    player.root.position.lerpVectors(flight.previous.position, flight.position, alpha);
    player.root.quaternion.slerpQuaternions(flight.previous.quaternion, flight.quaternion, alpha);
    player.setEngines(flight.throttle, flight.boost);
    for (const w of this.wingmen) {
      w.ship.root.position.lerpVectors(w.previous.position, w.position, alpha);
      w.ship.root.quaternion.slerpQuaternions(w.previous.quaternion, w.quaternion, alpha);
      w.ship.setEngines(flight.throttle, flight.boost);
    }
    const subject = this.shot.subject === 'fighter' ? player.root : this.capital.root;
    this.rig.update(frameDt, { position: subject.position, quaternion: subject.quaternion, boost: this.shot.subject === 'fighter' ? flight.boost : 0 }, this.dragging);
    this.dust.setVelocity(this.shot.subject === 'fighter' ? flight.velocity : this.v.set(0, 0, 0), flight.boost);
    this.effects.sync(this.settings.paused ? 0 : (alpha - 1) * this.loop.step);
    this.nose.set(0, 0, 4).applyQuaternion(player.root.quaternion).add(player.root.position);
    pipeline.shadows.setFocus(0, this.nose);
    pipeline.shadows.setFocus(1, this.capital.root.position);
    pipeline.speedLines = this.shot.subject === 'fighter' ? Math.max(0, flight.boost - 0.25) * 0.9 : 0;
    pipeline.render(this.rig.camera);
    this.track(frameDt);
  }

  dispose(): void {
    this.disposed = true;
    this.loop.stop();
    this.disposer.dispose();
    this.models.dispose();
    this.pipeline.dispose();
  }

  // -------------------------------------------------------------------- private

  private applyAll(): void {
    this.applyLighting();
    this.applyStyle();
    this.stage(this.shot);
  }

  private applyLighting(): void {
    const preset = lightingPresets.get(this.settings.lighting);
    this.pipeline.shared.applyLighting(preset);
    this.pipeline.exposure = preset.exposure;
    this.backdrop.update(0);
  }

  private applyStyle(): void {
    const s = this.settings;
    this.pipeline.outlineThickness = s.outline;
    this.pipeline.shared.light.uHalftone.value = s.halftone;
    this.pipeline.bloomStrength = s.bloom;
    this.pipeline.paper = s.paper ? 1 : 0;
    this.pipeline.inkOnly = s.inkOnly;
  }

  private stage(shot: LabShotDef): void {
    this.shot = shot;
    this.effects.clear();
    this.flight.reset(shot.start, shot.speed);
    this.player.root.position.copy(this.flight.position);
    this.player.root.quaternion.copy(this.flight.quaternion);
    for (const w of this.wingmen) this.updateWingman(w, 0, true);
    this.skirmish.reset(shot.skirmish);
    this.rig.setShot(toCameraShot(shot));
  }

  private updateWingman(w: Wingman, dt: number, snap: boolean): void {
    const t = this.pipeline.shared.frame.uTime.value;
    const goal = this.v.copy(w.slot);
    goal.x += Math.sin(t * 0.55 + w.phase) * 1.1;
    goal.y += Math.sin(t * 0.8 + w.phase * 2) * 0.8;
    goal.applyQuaternion(this.flight.quaternion).add(this.flight.position);
    if (snap) {
      w.position.copy(goal);
      w.quaternion.copy(this.flight.quaternion);
      w.previous.position.copy(goal);
      w.previous.quaternion.copy(w.quaternion);
      w.ship.root.position.copy(goal);
      w.ship.root.quaternion.copy(w.quaternion);
      return;
    }
    w.previous.position.copy(w.position);
    w.previous.quaternion.copy(w.quaternion);
    w.position.addScaledVector(this.flight.velocity, dt);
    dampVec(w.position, goal, 2.4, dt);
    dampQuat(w.quaternion, this.flight.quaternion, 2.0, dt);
    w.ship.velocity.copy(w.position).sub(w.previous.position).divideScalar(dt);
    w.ship.root.position.copy(w.position);
    w.ship.root.quaternion.copy(w.quaternion);
  }

  /** Fire one of everything off-screen so the first real explosion does not hitch on compile. */
  private primeShaders(): void {
    const p = this.flight.position.clone();
    this.effects.explosion(p, 1);
    this.effects.missile(p, new Vector3(0, 0, -50), 5);
    this.effects.update(1 / 60);
    this.render(1, 0);
    this.stage(this.shot);
  }

  private track(frameDt: number): void {
    const w = this.fpsWindow;
    w.time += frameDt;
    w.frames++;
    if (this.options.adaptive !== false && this.adaptive.update(frameDt)) {
      this.resize(this.viewport.width, this.viewport.height, this.viewport.dpr);
    }
    if (w.time < 0.5) return;
    const s = this.pipeline.stats;
    this.hooks.onStats({ fps: w.frames / w.time, drawCalls: s.drawCalls, triangles: s.triangles, width: s.width, height: s.height });
    w.time = 0;
    w.frames = 0;
  }
}

function toCameraShot(shot: LabShotDef): Shot {
  const c = shot.camera;
  if (c.kind === 'chase') {
    return { kind: 'chase', offset: new Vector3().fromArray(c.offset), look: new Vector3().fromArray(c.look), fov: c.fov };
  }
  const rad = Math.PI / 180;
  return { ...c, yaw: c.yawDeg * rad, pitch: c.pitchDeg * rad };
}
