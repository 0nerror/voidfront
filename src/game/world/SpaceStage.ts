import { Vector3 } from 'three';
import { factions, lightingPresets } from '@/data/registry';
import type { EnvironmentDef } from '@/data/schemas';
import { Disposer, type Disposable } from '../core/Disposer';
import { EffectsSystem } from '../effects/EffectsSystem';
import { Backdrop } from '../environment/Backdrop';
import { NebulaBaker } from '../environment/NebulaBaker';
import { SpaceDust } from '../environment/SpaceDust';
import { ModelLibrary } from '../models/ModelLibrary';
import { AdaptiveResolution } from '../rendering/AdaptiveResolution';
import { CameraRig } from '../rendering/camera/CameraRig';
import { RenderPipeline } from '../rendering/RenderPipeline';

export interface StageOptions {
  nebulaSize?: number;
  shadowSize?: number;
  adaptive?: boolean;
}

export interface PrintStyle {
  outline: number;
  halftone: number;
  bloom: number;
  paper: boolean;
  inkOnly: boolean;
}

export const DEFAULT_STYLE: PrintStyle = { outline: 1, halftone: 0.3, bloom: 0.75, paper: true, inkOnly: false };

export interface StageStats {
  fps: number;
  drawCalls: number;
  triangles: number;
  width: number;
  height: number;
}

export type Progress = (fraction: number, label: string) => void;

/** Let the page paint between heavy loading steps. */
export const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Everything needed to look at a place in space: pipeline, camera, sky, dust and effects.
 * Shared by the graphics lab and the game so both always show the same picture.
 */
export class SpaceStage implements Disposable {
  readonly pipeline: RenderPipeline;
  readonly rig = new CameraRig();
  readonly models = new ModelLibrary();
  readonly disposer = new Disposer();
  backdrop!: Backdrop;
  dust!: SpaceDust;
  effects!: EffectsSystem;
  disposed = false;
  private readonly adaptive = new AdaptiveResolution();
  private readonly viewport = { width: 1280, height: 720, dpr: 1 };
  private readonly fps = { time: 0, frames: 0 };
  private quality = 1;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly environment: EnvironmentDef,
    private readonly options: StageOptions = {},
  ) {
    this.pipeline = new RenderPipeline(canvas, options.shadowSize ?? 2048);
  }

  /** Bake the sky and add the scenery. Resolves false if disposed part-way. */
  async load(liveries: { debris: string; missile: string }, progress: Progress): Promise<boolean> {
    const { shared, renderer, world, backdrop } = this.pipeline;
    const baker = this.disposer.add(new NebulaBaker(this.environment.nebula, this.options.nebulaSize ?? 1536));
    while (!baker.done) {
      progress(baker.progress, 'Painting the nebula');
      await breathe();
      if (this.disposed) return false;
      baker.bakeNextFace(renderer);
    }
    shared.sky.uSkyCube.value = baker.target.texture;
    this.backdrop = this.disposer.add(new Backdrop(shared, this.environment, factions.get('ancient').livery));
    backdrop.add(this.backdrop.group);
    this.dust = this.disposer.add(new SpaceDust(shared, this.environment.dust));
    world.add(this.dust.mesh);
    this.effects = this.disposer.add(
      new EffectsSystem(shared, factions.get(liveries.debris).livery, factions.get(liveries.missile).livery),
    );
    world.add(this.effects.group);
    return true;
  }

  applyLighting(id: string): void {
    const preset = lightingPresets.get(id);
    this.pipeline.shared.applyLighting(preset);
    this.pipeline.exposure = preset.exposure;
    this.backdrop.update(0);
  }

  applyStyle(s: PrintStyle): void {
    this.pipeline.outlineThickness = s.outline;
    this.pipeline.shared.light.uHalftone.value = s.halftone;
    this.pipeline.bloomStrength = s.bloom;
    this.pipeline.paper = s.paper ? 1 : 0;
    this.pipeline.inkOnly = s.inkOnly;
  }

  /** Extra resolution on top of the display's own. 1 is normal. */
  setQuality(quality: number): void {
    if (quality === this.quality) return;
    this.quality = quality;
    this.applySize();
  }

  resize(width: number, height: number, dpr: number): void {
    Object.assign(this.viewport, { width, height, dpr });
    this.applySize();
  }

  /** Fire one of everything off-screen so the first real explosion does not hitch on compile. */
  primeEffects(at: Vector3): void {
    this.effects.explosion(at, 1);
    this.effects.missile(at, new Vector3(0, 0, -50), 5);
    this.effects.update(1 / 60);
  }

  /** Count a frame. Returns fresh stats twice a second, otherwise null. */
  track(frameDt: number): StageStats | null {
    const w = this.fps;
    w.time += frameDt;
    w.frames++;
    if (this.options.adaptive !== false && this.adaptive.update(frameDt)) this.applySize();
    if (w.time < 0.5) return null;
    const { drawCalls, triangles, width, height } = this.pipeline.stats;
    const stats = { fps: w.frames / w.time, drawCalls, triangles, width, height };
    w.time = 0;
    w.frames = 0;
    return stats;
  }

  dispose(): void {
    this.disposed = true;
    this.disposer.dispose();
    this.models.dispose();
    this.pipeline.dispose();
  }

  private applySize(): void {
    const { width, height, dpr } = this.viewport;
    const adaptive = this.options.adaptive === false ? 1 : this.adaptive.scale;
    this.pipeline.setSize(width, height, Math.min(dpr, 2), this.quality * adaptive);
    this.rig.setAspect(width / height);
  }
}
