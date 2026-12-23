import { clamp } from '../core/math';

/**
 * Trades resolution for frame rate. Reacts slowly and in steps, because every change
 * reallocates render targets.
 */
export class AdaptiveResolution {
  scale = 1;
  private average = 1 / 60;
  private cooldown = 1.5;

  constructor(
    private readonly min = 0.55,
    private readonly budget = 1 / 52,
    private readonly headroom = 1 / 100,
  ) {}

  /** Returns true when `scale` changed. */
  update(frameDt: number): boolean {
    this.average += (Math.min(frameDt, 0.25) - this.average) * 0.06;
    this.cooldown -= frameDt;
    if (this.cooldown > 0) return false;
    const before = this.scale;
    if (this.average > this.budget) this.scale = clamp(this.scale - 0.15, this.min, 1);
    else if (this.average < this.headroom) this.scale = clamp(this.scale + 0.1, this.min, 1);
    this.cooldown = this.scale < before ? 1.5 : 5;
    return Math.abs(this.scale - before) > 1e-3;
  }
}
