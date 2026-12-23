import { Quaternion, Vector3 } from 'three';
import { environments, factions, labShots, ships } from '@/data/registry';
import type { LabShotDef } from '@/data/schemas';
import type { Disposable } from '../core/Disposer';
import { GameLoop, type LoopClient } from '../core/GameLoop';
import { dampQuat, dampVec } from '../core/math';
import { ShipVisual } from '../entities/ShipVisual';
import { AsteroidField } from '../environment/AsteroidField';
import type { Shot } from '../rendering/camera/CameraRig';
import { RockField } from '../world/RockField';
import { breathe, SpaceStage, type PrintStyle, type StageOptions, type StageStats } from '../world/SpaceStage';
import { DemoFlight } from './DemoFlight';
import { Skirmish } from './Skirmish';

export interface LabSettings extends PrintStyle {
  shot: string;
  lighting: string;
  livery: string;
  paused: boolean;
  supersample: boolean;
}

export interface LabHooks {
  onProgress(fraction: number, label: string): void;
  onStats(stats: StageStats): void;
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
  private readonly stage: SpaceStage;
  private readonly flight = new DemoFlight();
  private readonly environment = environments.get('shattered-gate');
  private settings: LabSettings;
  private shot: LabShotDef;
  private ready = false;
  private dragging = false;
  private player!: ShipVisual;
  private capital!: ShipVisual;
  private wingmen: Wingman[] = [];
  private skirmish!: Skirmish;
  private rocks!: RockField;
  private asteroids!: AsteroidField;
  private readonly nose = new Vector3();
  private readonly v = new Vector3();

  constructor(
    canvas: HTMLCanvasElement,
    settings: LabSettings,
    private readonly hooks: LabHooks,
    options: StageOptions = {},
  ) {
    this.settings = { ...settings };
    this.shot = labShots.get(settings.shot);
    this.stage = new SpaceStage(canvas, options);
    this.loop = new GameLoop(this);
  }

  /** Build everything, yielding between heavy steps so the page stays responsive. */
  async load(): Promise<void> {
    const { stage } = this;
    const { shared, world } = stage.pipeline;
    const sky = await stage.enter(this.environment, (f, label) => this.hooks.onProgress(f * 0.5, label));
    if (!sky) return;
    stage.setLiveries(factions.get('veyr').livery, factions.get('terran').livery);

    this.hooks.onProgress(0.55, 'Laying down hulls');
    await breathe();
    const halberd = ships.get('tcn-halberd');
    const basilarch = ships.get('vdm-basilarch');
    const [halberdModel, basilarchModel] = await Promise.all([stage.models.load(halberd), stage.models.load(basilarch)]);
    if (stage.disposed) return;
    const terran = factions.get(halberd.faction);
    const veyr = factions.get(basilarch.faction);

    this.player = stage.disposer.add(new ShipVisual(shared, halberd, halberdModel, factions.get(this.settings.livery), { objectId: 1 }));
    world.add(this.player.root);
    this.wingmen = [
      [new Vector3(-23, -3.5, 19), 1.3],
      [new Vector3(27, 5, 34), 4.1],
    ].map(([slot, phase], i) => {
      const ship = stage.disposer.add(new ShipVisual(shared, halberd, halberdModel, terran, { objectId: 2 + i }));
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
    this.capital = stage.disposer.add(new ShipVisual(shared, basilarch, basilarchModel, veyr, { objectId: 5 }));
    this.capital.root.position.copy(CAPITAL_POSITION);
    this.capital.root.rotation.set(0.05, Math.PI * 0.8, 0.07);
    this.capital.setEngines(0.55, 0);
    world.add(this.capital.root);

    this.hooks.onProgress(0.75, 'Charting the belt');
    await breathe();
    // Keep the opening view of the Gate and planet unobstructed
    const sightline = [220, 340, 480, 660, 900].flatMap((d) => [
      { c: new Vector3(-0.25 * d, 0.08 * d, 700 - d), r: 40 + d * 0.16 },
      { c: new Vector3(0.52 * d, -0.22 * d, 700 - d), r: 20 + d * 0.13 },
    ]);
    const { rock, ...belt } = this.environment.asteroids;
    this.rocks = stage.disposer.add(
      new RockField([{ center: [0, 0, 0], ...belt }], {
        path: this.flight.path,
        radius: 48,
        spheres: [{ c: CAPITAL_POSITION, r: 430 }, ...sightline],
      }),
    );
    this.asteroids = stage.disposer.add(new AsteroidField(shared, rock, this.rocks));
    world.add(this.asteroids.group);
    this.skirmish = new Skirmish(stage.effects, [this.player, ...this.wingmen.map((w) => w.ship)], this.capital, {
      friendly: terran.engine.mid,
      hostile: veyr.engine.outer,
    });

    this.ready = true;
    this.applyAll();
    this.hooks.onProgress(0.92, 'Warming the shaders');
    await breathe();
    if (stage.disposed) return;
    this.primeShaders();
    this.hooks.onProgress(1, 'Ready');
  }

  // ------------------------------------------------------------------ controls

  apply(next: LabSettings): void {
    const before = this.settings;
    this.settings = { ...next };
    if (!this.ready) return;
    if (next.shot !== before.shot) this.setShot(labShots.get(next.shot));
    if (next.lighting !== before.lighting) this.stage.applyLighting(next.lighting);
    if (next.livery !== before.livery) this.player.setFaction(factions.get(next.livery));
    this.stage.setQuality(next.supersample ? 1.5 : 1);
    this.stage.applyStyle(next);
  }

  resize(width: number, height: number, dpr: number): void {
    this.stage.resize(width, height, dpr);
  }

  drag(dx: number, dy: number): void {
    this.stage.rig.rotateBy(dx * 0.0052, dy * 0.0046);
  }

  set isDragging(v: boolean) {
    this.dragging = v;
  }

  zoom(factor: number): void {
    this.stage.rig.zoomBy(factor);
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
      this.stage.effects.missile(p, d.multiplyScalar(45).add(this.flight.velocity), 2.1);
    }
  }

  detonate(): void {
    if (!this.ready) return;
    if (this.shot.subject === 'capital') {
      const m = this.capital.root.matrixWorld;
      this.stage.effects.chainExplosion(new Vector3(-70, 45, -190).applyMatrix4(m), new Vector3(60, 60, 220).applyMatrix4(m), 34, 12, 2.6);
      return;
    }
    // Place it in view, beyond the subject, matching its motion so it can be studied
    const cam = this.stage.rig.camera;
    const forward = cam.getWorldDirection(new Vector3());
    const right = new Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const at = this.player.root.position.clone().addScaledVector(forward, 34).addScaledVector(right, 13);
    this.stage.effects.explosion(at, 6.5, undefined, this.flight.velocity.clone());
    this.stage.rig.addTrauma(0.75);
  }

  /** Deterministic still: reset the shot, simulate `seconds`, draw once. */
  still(seconds: number): void {
    this.setShot(this.shot);
    this.loop.fastForward(seconds);
    this.render(1, 1 / 60);
    this.render(1, 1 / 60);
  }

  // ---------------------------------------------------------------- loop client

  fixedUpdate(dt: number): void {
    if (!this.ready || this.settings.paused) return;
    this.stage.pipeline.shared.frame.uTime.value += dt;
    this.flight.fixedUpdate(dt);
    this.player.velocity.copy(this.flight.velocity);
    this.player.root.position.copy(this.flight.position);
    this.player.root.quaternion.copy(this.flight.quaternion);
    for (const w of this.wingmen) this.updateWingman(w, dt, false);
    this.skirmish.update(dt);
    this.stage.effects.update(dt);
    this.rocks.update(dt, this.flight.position);
    this.stage.backdrop.update(dt);
  }

  render(alpha: number, frameDt: number): void {
    if (!this.ready) return;
    const { flight, player } = this;
    const { pipeline } = this.stage;
    this.asteroids.sync();
    player.root.position.lerpVectors(flight.previous.position, flight.position, alpha);
    player.root.quaternion.slerpQuaternions(flight.previous.quaternion, flight.quaternion, alpha);
    player.setEngines(flight.throttle, flight.boost);
    for (const w of this.wingmen) {
      w.ship.root.position.lerpVectors(w.previous.position, w.position, alpha);
      w.ship.root.quaternion.slerpQuaternions(w.previous.quaternion, w.quaternion, alpha);
      w.ship.setEngines(flight.throttle, flight.boost);
    }
    const subject = this.shot.subject === 'fighter' ? player.root : this.capital.root;
    this.stage.rig.update(frameDt, { position: subject.position, quaternion: subject.quaternion, boost: this.shot.subject === 'fighter' ? flight.boost : 0 }, this.dragging);
    this.stage.dust.setVelocity(this.shot.subject === 'fighter' ? flight.velocity : this.v.set(0, 0, 0), flight.boost);
    this.stage.effects.sync(this.settings.paused ? 0 : (alpha - 1) * this.loop.step);
    this.nose.set(0, 0, 4).applyQuaternion(player.root.quaternion).add(player.root.position);
    pipeline.shadows.setFocus(0, this.nose);
    pipeline.shadows.setFocus(1, this.capital.root.position);
    pipeline.speedLines = this.shot.subject === 'fighter' ? Math.max(0, flight.boost - 0.25) * 0.9 : 0;
    pipeline.render(this.stage.rig.camera);
    const stats = this.stage.track(frameDt);
    if (stats) this.hooks.onStats(stats);
  }

  dispose(): void {
    this.loop.stop();
    this.stage.dispose();
  }

  // -------------------------------------------------------------------- private

  private applyAll(): void {
    this.stage.applyLighting(this.settings.lighting);
    this.stage.setQuality(this.settings.supersample ? 1.5 : 1);
    this.stage.applyStyle(this.settings);
    this.setShot(this.shot);
  }

  private setShot(shot: LabShotDef): void {
    this.shot = shot;
    this.stage.effects.clear();
    this.flight.reset(shot.start, shot.speed);
    this.player.root.position.copy(this.flight.position);
    this.player.root.quaternion.copy(this.flight.quaternion);
    for (const w of this.wingmen) this.updateWingman(w, 0, true);
    this.skirmish.reset(shot.skirmish);
    this.stage.rig.setShot(toCameraShot(shot));
  }

  private updateWingman(w: Wingman, dt: number, snap: boolean): void {
    const t = this.stage.pipeline.shared.frame.uTime.value;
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

  private primeShaders(): void {
    this.stage.primeEffects(this.flight.position);
    this.render(1, 0);
    this.setShot(this.shot);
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
