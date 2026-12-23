import { Quaternion, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Disposer } from '@/game/core/Disposer';
import { GameLoop } from '@/game/core/GameLoop';
import { damp, smoothstep } from '@/game/core/math';
import { Random } from '@/game/core/random';
import { AdaptiveResolution } from '@/game/rendering/AdaptiveResolution';
import { CameraRig } from '@/game/rendering/camera/CameraRig';

const client = () => ({ fixedUpdate: vi.fn(), render: vi.fn() });

describe('GameLoop', () => {
  it('carries on after a frame that failed', () => {
    let next: ((now: number) => void) | null = null;
    vi.stubGlobal('requestAnimationFrame', (fn: (now: number) => void) => ((next = fn), 1));
    let frames = 0;
    const loop = new GameLoop({
      fixedUpdate: () => undefined,
      render: () => {
        if (++frames === 1) throw new Error('bad frame');
      },
    });
    loop.start();
    expect(() => next!(0)).toThrow('bad frame');
    next!(16);
    expect(frames).toBe(2);
    vi.unstubAllGlobals();
  });

  it('runs the same number of steps whatever the frame rate', () => {
    for (const fps of [24, 30, 60, 144, 240]) {
      const c = client();
      const loop = new GameLoop(c);
      for (let i = 0; i < fps * 4; i++) loop.advance(1 / fps);
      expect(Math.abs(c.fixedUpdate.mock.calls.length - 240)).toBeLessThanOrEqual(1);
      expect(c.render).toHaveBeenCalledTimes(fps * 4);
    }
  });

  it('always steps by the fixed dt and interpolates within 0..1', () => {
    const c = client();
    const loop = new GameLoop(c);
    for (const dt of [0.003, 0.02, 0.011, 0.05]) loop.advance(dt);
    for (const [dt] of c.fixedUpdate.mock.calls) expect(dt).toBeCloseTo(1 / 60);
    for (const [alpha] of c.render.mock.calls) {
      expect(alpha).toBeGreaterThanOrEqual(0);
      expect(alpha).toBeLessThanOrEqual(1);
    }
  });

  it('does not spiral after a stall', () => {
    const c = client();
    const loop = new GameLoop(c, { maxStepsPerFrame: 5 });
    expect(loop.advance(30)).toBe(5);
    expect(loop.advance(1 / 60)).toBeLessThanOrEqual(2);
  });

  it('fast-forwards deterministically without rendering', () => {
    const c = client();
    new GameLoop(c).fastForward(2);
    expect(c.fixedUpdate).toHaveBeenCalledTimes(120);
    expect(c.render).not.toHaveBeenCalled();
  });
});

describe('math', () => {
  it('damp is frame-rate independent', () => {
    let a = 0;
    let b = 0;
    for (let i = 0; i < 30; i++) a = damp(a, 10, 4, 1 / 30);
    for (let i = 0; i < 144; i++) b = damp(b, 10, 4, 1 / 144);
    expect(a).toBeCloseTo(b, 6);
  });

  it('smoothstep supports descending edges', () => {
    expect(smoothstep(1.5, 0.5, 2)).toBe(0);
    expect(smoothstep(1.5, 0.5, 0.2)).toBe(1);
  });

  it('Random is reproducible and in range', () => {
    const a = new Random(7);
    const b = new Random(7);
    for (let i = 0; i < 200; i++) {
      const v = a.range(-2, 3);
      expect(v).toBe(b.range(-2, 3));
      expect(v).toBeGreaterThanOrEqual(-2);
      expect(v).toBeLessThan(3);
    }
  });
});

describe('Disposer', () => {
  it('releases in reverse order, once', () => {
    const order: number[] = [];
    const d = new Disposer();
    d.add({ dispose: () => order.push(1) });
    d.add({ dispose: () => order.push(2) });
    d.dispose();
    d.dispose();
    expect(order).toEqual([2, 1]);
  });
});

describe('AdaptiveResolution', () => {
  it('drops under load, stops at the floor, and recovers', () => {
    const a = new AdaptiveResolution(0.55);
    for (let i = 0; i < 600; i++) a.update(1 / 20);
    expect(a.scale).toBeCloseTo(0.55);
    for (let i = 0; i < 12000; i++) a.update(1 / 144);
    expect(a.scale).toBe(1);
  });

  it('leaves a steady 60 fps alone', () => {
    const a = new AdaptiveResolution();
    for (let i = 0; i < 1200; i++) expect(a.update(1 / 60)).toBe(false);
  });
});

describe('CameraRig', () => {
  const run = (hz: number) => {
    const rig = new CameraRig();
    rig.setAspect(16 / 9);
    rig.setShot({ kind: 'chase', offset: new Vector3(0, 4, 18), look: new Vector3(0, 1, -40), fov: 55 });
    const subject = { position: new Vector3(), quaternion: new Quaternion(), boost: 0 };
    for (let i = 0; i < hz * 2; i++) {
      subject.position.z -= 150 / hz;
      rig.update(1 / hz, subject, false);
    }
    return { rig, subject };
  };

  it('keeps a constant chase distance at speed', () => {
    const { rig, subject } = run(60);
    expect(rig.camera.position.distanceTo(subject.position)).toBeCloseTo(Math.hypot(4, 18), 1);
  });

  it('lands in the same place at 30 and 144 Hz', () => {
    const a = run(30);
    const b = run(144);
    expect(a.rig.camera.position.distanceTo(b.rig.camera.position)).toBeLessThan(0.05);
  });
});
