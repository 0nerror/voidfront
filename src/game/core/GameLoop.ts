export interface LoopClient {
  /** Advance the simulation by exactly `dt` seconds. */
  fixedUpdate(dt: number): void;
  /** Draw. `alpha` is the 0..1 blend between the previous and current sim state. */
  render(alpha: number, frameDt: number): void;
}

export interface LoopOptions {
  stepHz?: number;
  /** Upper bound on catch-up steps per frame, so a stalled tab cannot spiral. */
  maxStepsPerFrame?: number;
}

/**
 * The only requestAnimationFrame owner in the game. Simulation runs at a fixed rate and
 * rendering interpolates, so handling is identical at 40 fps and 144 fps.
 */
export class GameLoop {
  readonly step: number;
  timeScale = 1;
  private readonly maxSteps: number;
  private accumulator = 0;
  private last = -1;
  private handle = 0;
  private running = false;

  constructor(
    private readonly client: LoopClient,
    options: LoopOptions = {},
  ) {
    this.step = 1 / (options.stepHz ?? 60);
    this.maxSteps = options.maxStepsPerFrame ?? 5;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = -1;
    this.handle = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.handle);
  }

  /** Feed real elapsed seconds through the accumulator. Returns the number of steps run. */
  advance(elapsed: number): number {
    const frameDt = Math.max(0, Math.min(elapsed, this.maxSteps * this.step));
    this.accumulator += frameDt * this.timeScale;
    let steps = 0;
    while (this.accumulator >= this.step - 1e-9 && steps < this.maxSteps) {
      this.client.fixedUpdate(this.step);
      this.accumulator -= this.step;
      steps++;
    }
    if (steps === this.maxSteps) this.accumulator = Math.min(this.accumulator, this.step * 0.999);
    this.accumulator = Math.max(0, this.accumulator);
    this.client.render(Math.min(1, this.accumulator / this.step), frameDt);
    return steps;
  }

  /** Run the simulation forward without drawing. Used for deterministic captures. */
  fastForward(seconds: number): void {
    const steps = Math.round(seconds / this.step);
    for (let i = 0; i < steps; i++) this.client.fixedUpdate(this.step);
  }

  private readonly frame = (now: number): void => {
    if (!this.running) return;
    const elapsed = this.last < 0 ? this.step : (now - this.last) / 1000;
    this.last = now;
    // Booked first: one bad frame must not be the last one
    this.handle = requestAnimationFrame(this.frame);
    this.advance(elapsed);
  };
}
