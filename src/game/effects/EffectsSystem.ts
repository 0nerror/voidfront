import {
  Color,
  CylinderGeometry,
  DoubleSide,
  Euler,
  GLSL3,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from 'three';
import type { Livery } from '@/data/schemas';
import { Disposer, type Disposable } from '../core/Disposer';
import { Random } from '../core/random';
import { block, MeshBuilder } from '../models/MeshBuilder';
import { paint } from '../models/surface';
import { createEffectMaterial } from '../rendering/materials/effectMaterial';
import { ToonMaterial } from '../rendering/materials/ToonMaterial';
import { RenderLayer } from '../rendering/RenderLayers';
import type { SharedUniforms } from '../rendering/SharedUniforms';
import { boltFrag, boltVert, burstFrag, burstVert, puffFrag, puffVert } from '../shaders';
import { InstancePool } from './InstancePool';

interface Bolt { p: Vector3; v: Vector3; dir: Vector3; radius: number; length: number; color: Color; age: number; life: number; drag: number }
interface Puff { p: Vector3; v: Vector3; r0: number; r1: number; age: number; life: number; seed: number; heat: number; cool: number; kind: number; drag: number }
interface Burst { p: Vector3; axis: Vector3; r0: number; r1: number; age: number; life: number; seed: number; kind: number; gain: number; tint: Color }
interface Shard { p: Vector3; v: Vector3; q: Quaternion; axis: Vector3; spin: number; size: number; age: number; life: number; smoke: number }
interface Missile { p: Vector3; v: Vector3; age: number; life: number; trail: number; seed: number }
interface Delayed { at: number; run: () => void }

export const PUFF_FIRE = 0;
export const PUFF_SMOKE = 1;
export const PUFF_EXHAUST = 2;

const MAX_SHARDS = 120;
const MAX_MISSILES = 24;
const FORWARD = new Vector3(0, 0, -1);

const put4 = (a: Float32Array, i: number, x: number, y: number, z: number, w: number): void => {
  const o = i * 4;
  a[o] = x;
  a[o + 1] = y;
  a[o + 2] = z;
  a[o + 3] = w;
};
const put3 = (a: Float32Array, i: number, x: number, y: number, z: number): void => {
  const o = i * 3;
  a[o] = x;
  a[o + 1] = y;
  a[o + 2] = z;
};

/**
 * Every transient visual: bolts, missiles, smoke, bursts and wreckage. All pooled; a frame
 * costs at most five draw calls however busy the battle gets.
 */
export class EffectsSystem implements Disposable {
  readonly group = new Group();
  private readonly disposer = new Disposer();
  private readonly rng = new Random(31337);
  private clock = 0;
  private delayed: Delayed[] = [];

  private readonly bolts: InstancePool<Bolt>;
  private readonly puffs: InstancePool<Puff>;
  private readonly bursts: InstancePool<Burst>;
  private readonly shards: Shard[] = [];
  private readonly missiles: Missile[] = [];
  private readonly shardMesh: InstancedMesh;
  private readonly missileMesh: InstancedMesh;

  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly s = new Vector3();
  private readonly t = new Vector3();

  constructor(shared: SharedUniforms, debrisLivery: Livery, missileLivery: Livery) {
    const plane = new PlaneGeometry(1, 1);
    const tube = new CylinderGeometry(1, 1, 1, 10, 9, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);

    this.bolts = this.disposer.add(
      new InstancePool<Bolt>(tube, 400, { aHead: 4, aDir: 4, aTint: 4 }, () => ({
        p: new Vector3(), v: new Vector3(), dir: new Vector3(), radius: 0, length: 0, color: new Color(), age: 0, life: 1, drag: 0,
      })),
    );
    this.puffs = this.disposer.add(
      new InstancePool<Puff>(plane, 900, { aPuff: 4, aState: 4 }, () => ({
        p: new Vector3(), v: new Vector3(), r0: 0, r1: 0, age: 0, life: 1, seed: 0, heat: 0, cool: 1, kind: 0, drag: 0,
      })),
    );
    this.bursts = this.disposer.add(
      new InstancePool<Burst>(plane, 96, { aBurst: 4, aInfo: 4, aAxis: 3, aTint: 3 }, () => ({
        p: new Vector3(), axis: new Vector3(), r0: 0, r1: 0, age: 0, life: 1, seed: 0, kind: 0, gain: 1, tint: new Color(),
      })),
    );

    this.addGlow(this.bolts, 'Bolts', boltVert, boltFrag);
    this.addGlow(this.bursts, 'Bursts', burstVert, burstFrag);

    const puffMaterial = this.disposer.add(
      new ShaderMaterial({ name: 'Puffs', glslVersion: GLSL3, vertexShader: puffVert, fragmentShader: puffFrag }),
    );
    puffMaterial.uniforms = { ...shared.frame, ...shared.light };
    this.addPool(new Mesh(this.puffs.geometry, puffMaterial));

    const debris = this.disposer.add(
      new ToonMaterial(shared, { livery: debrisLivery, inkClass: 'fighter', panelScale: 0.3, panelLine: 0.01, objectId: 9 }),
    );
    const chunk = new MeshBuilder()
      .add(block(1, 0.26, 1.5, 0.08, 0.55), paint('primary', 'panels'))
      .add(block(0.7, 0.16, 0.9, 0.05, 0.8), paint('secondary'), { at: new Matrix4().makeTranslation(0.1, 0.18, -0.1) })
      .add(block(0.16, 0.16, 2.0, 0.03), paint('metal'), { at: new Matrix4().makeTranslation(-0.3, -0.12, 0.2) })
      .build();
    this.shardMesh = this.disposer.add(new InstancedMesh(this.disposer.add(chunk), debris, MAX_SHARDS));
    const torpedo = new MeshBuilder()
      .add(block(0.36, 0.36, 2.4, 0.12), paint('primary'))
      .add(block(0.3, 0.3, 0.8, 0.12, 1.15), paint('accent'), { at: new Matrix4().makeTranslation(0, 0, -1.5) })
      .add(block(1.2, 0.05, 0.6, 0.02), paint('metal'), { at: new Matrix4().makeTranslation(0, 0, 0.9) })
      .add(block(0.05, 1.2, 0.6, 0.02), paint('metal'), { at: new Matrix4().makeTranslation(0, 0, 0.9) })
      .add(block(0.24, 0.24, 0.1, 0.05), paint('glow'), { at: new Matrix4().makeTranslation(0, 0, 1.24) })
      .build();
    const missileMaterial = this.disposer.add(
      new ToonMaterial(shared, { livery: missileLivery, inkClass: 'fighter', panelScale: 0.5, panelLine: 0.01, objectId: 10 }),
    );
    this.missileMesh = this.disposer.add(new InstancedMesh(this.disposer.add(torpedo), missileMaterial, MAX_MISSILES));
    for (const mesh of [this.shardMesh, this.missileMesh]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  get liveCount(): number {
    return this.bolts.count + this.puffs.count + this.bursts.count + this.shards.length + this.missiles.length;
  }

  // ---------------------------------------------------------------- emitters

  bolt(from: Vector3, direction: Vector3, o: { speed: number; color: Color; radius: number; length: number; life: number; inherit?: Vector3 }): void {
    const b = this.bolts.spawn();
    if (!b) return;
    b.p.copy(from);
    b.v.copy(direction).multiplyScalar(o.speed);
    if (o.inherit) b.v.add(o.inherit);
    b.dir.copy(b.v).normalize();
    b.radius = o.radius;
    b.length = o.length;
    b.color.copy(o.color);
    b.age = 0;
    b.life = o.life;
    b.drag = 0;
    this.burst(from, 2, o.radius * 9, o.radius * 12, 0.09, o.color, 0.7, o.inherit);
  }

  missile(from: Vector3, velocity: Vector3, life: number): void {
    if (this.missiles.length >= MAX_MISSILES) return;
    this.missiles.push({ p: from.clone(), v: velocity.clone(), age: 0, life, trail: 0, seed: this.rng.next() });
  }

  puff(kind: number, p: Vector3, v: Vector3, r0: number, r1: number, life: number, heat = 0, cool = 1.6, drag = 2.2): void {
    const f = this.puffs.spawn();
    if (!f) return;
    f.p.copy(p);
    f.v.copy(v);
    f.r0 = r0;
    f.r1 = r1;
    f.age = 0;
    f.life = life;
    f.seed = this.rng.next();
    f.heat = heat;
    f.cool = cool;
    f.kind = kind;
    f.drag = drag;
  }

  /** kind: 0 impact star, 1 energy ring, 2 soft glow */
  burst(p: Vector3, kind: 0 | 1 | 2, r0: number, r1: number, life: number, tint: Color, gain = 1, axis: Vector3 = FORWARD): void {
    const b = this.bursts.spawn();
    if (!b) return;
    b.p.copy(p);
    b.axis.copy(axis).normalize();
    b.r0 = r0;
    b.r1 = r1;
    b.age = 0;
    b.life = life;
    b.seed = this.rng.next() * 50;
    b.kind = kind;
    b.gain = gain;
    b.tint.copy(tint);
  }

  /**
   * Layered explosion: white impact star, energy ring, inked fireball that cools into
   * smoke, sparks, then tumbling plate. `size` is roughly the fireball radius in metres.
   */
  explosion(p: Vector3, size: number, tint = new Color('#ff8a2a'), drift = new Vector3()): void {
    const { rng } = this;
    const life = 1.25 + Math.log2(1 + size) * 0.16;
    this.burst(p, 0, size * 1.2, size * 3.1, 0.2, tint, 1.2);
    this.burst(p, 2, size * 4.2, size * 3, 0.5, tint, 0.75);
    const axis = new Vector3(rng.range(-0.5, 0.5), 1, rng.range(-0.5, 0.5)).normalize();
    this.burst(p, 1, size * 0.6, size * 3.5, 0.75, tint, 0.9, axis);
    const n = Math.round(16 + Math.min(size, 40) * 0.45);
    for (let i = 0; i < n; i++) {
      const dir = this.randomDirection();
      const reach = Math.pow(rng.next(), 0.6);
      const start = this.t.copy(p).addScaledVector(dir, size * 0.22 * reach);
      const speed = size * rng.range(0.9, 3.4) * reach;
      this.puff(PUFF_FIRE, start, dir.multiplyScalar(speed).add(drift), size * rng.range(0.16, 0.3), size * rng.range(0.34, 0.68), life * rng.range(0.6, 1.1), rng.range(0.85, 1.15), 1.9 / life, 2.6);
    }
    for (let i = 0; i < 16; i++) {
      const b = this.bolts.spawn();
      if (!b) break;
      this.randomDirection(b.dir);
      b.p.copy(p);
      b.v.copy(b.dir).multiplyScalar(size * rng.range(4, 10)).add(drift);
      b.dir.copy(b.v).normalize();
      b.radius = size * rng.range(0.018, 0.035);
      b.length = size * rng.range(0.5, 1.3);
      b.color.copy(tint);
      b.age = 0;
      b.life = rng.range(0.35, 0.8);
      b.drag = 1.8;
    }
    const shards = Math.min(MAX_SHARDS - this.shards.length, Math.round(7 + Math.min(size, 20) * 0.4));
    for (let i = 0; i < shards; i++) {
      const dir = this.randomDirection(new Vector3());
      this.shards.push({
        p: p.clone().addScaledVector(dir, size * 0.2),
        v: dir.clone().multiplyScalar(size * rng.range(1, 3.2)).add(drift),
        q: new Quaternion().setFromEuler(new Euler(rng.range(0, 6), rng.range(0, 6), 0)),
        axis: this.randomDirection(new Vector3()),
        spin: rng.range(1.5, 8),
        size: size * rng.range(0.05, 0.15),
        age: 0,
        life: rng.range(1.6, 3.4),
        smoke: 0,
      });
    }
  }

  /** Rolling chain of detonations along a line, ending in a large one. For capital ships. */
  chainExplosion(a: Vector3, b: Vector3, size: number, count: number, duration: number): void {
    for (let i = 0; i < count; i++) {
      const p = a.clone().lerp(b, this.rng.next()).addScaledVector(this.randomDirection(), size * 0.8);
      const s = size * this.rng.range(0.3, 0.7);
      this.later((i / count) * duration, () => this.explosion(p, s));
    }
    this.later(duration, () => this.explosion(a.clone().lerp(b, 0.5), size * 1.7, new Color('#ff6a3a')));
  }

  later(delay: number, run: () => void): void {
    this.delayed.push({ at: this.clock + delay, run });
  }

  // ---------------------------------------------------------------- simulation

  update(dt: number): void {
    this.clock += dt;
    if (this.delayed.length > 0) {
      const due = this.delayed.filter((d) => d.at <= this.clock);
      this.delayed = this.delayed.filter((d) => d.at > this.clock);
      for (const d of due) d.run();
    }
    this.updateMissiles(dt);
    this.updateShards(dt);
    this.bolts.update((b) => {
      b.age += dt;
      if (b.drag > 0) b.v.multiplyScalar(Math.exp(-b.drag * dt));
      b.p.addScaledVector(b.v, dt);
      return b.age < b.life;
    });
    this.puffs.update((f) => {
      f.age += dt;
      f.v.multiplyScalar(Math.exp(-f.drag * dt));
      f.p.addScaledVector(f.v, dt);
      f.heat = Math.max(0, f.heat - f.cool * dt * 0.62);
      return f.age < f.life;
    });
    this.bursts.update((b) => (b.age += dt) < b.life);
  }

  /**
   * Push pooled state to the GPU. Called once per rendered frame, not per sim step.
   * `lag` is how many seconds the interpolated frame trails the simulation (<= 0).
   */
  sync(lag = 0): void {
    this.bolts.upload((b, i, a) => {
      const fade = Math.min(1, (b.life - b.age) * 8);
      put4(a.aHead!, i, b.p.x + b.v.x * lag, b.p.y + b.v.y * lag, b.p.z + b.v.z * lag, b.radius);
      put4(a.aDir!, i, b.dir.x, b.dir.y, b.dir.z, b.length);
      put4(a.aTint!, i, b.color.r, b.color.g, b.color.b, fade);
    });
    this.puffs.upload((f, i, a) => {
      const t = f.age / f.life;
      const r = f.r0 + (f.r1 - f.r0) * (1 - Math.pow(1 - t, 3));
      put4(a.aPuff!, i, f.p.x + f.v.x * lag, f.p.y + f.v.y * lag, f.p.z + f.v.z * lag, r);
      put4(a.aState!, i, t, f.seed, f.heat, f.kind);
    });
    this.bursts.upload((b, i, a) => {
      const t = b.age / b.life;
      const r = b.r0 + (b.r1 - b.r0) * (1 - Math.pow(1 - t, 3));
      put4(a.aBurst!, i, b.p.x, b.p.y, b.p.z, r);
      put4(a.aInfo!, i, t, b.seed, b.kind, b.gain);
      put3(a.aAxis!, i, b.axis.x, b.axis.y, b.axis.z);
      put3(a.aTint!, i, b.tint.r, b.tint.g, b.tint.b);
    });
    this.shards.forEach((d, i) => {
      const k = Math.min(1, (d.life - d.age) * 2.5);
      this.shardMesh.setMatrixAt(i, this.m.compose(this.t.copy(d.p).addScaledVector(d.v, lag), d.q, this.s.setScalar(d.size * k)));
    });
    this.missiles.forEach((d, i) => {
      this.q.setFromUnitVectors(FORWARD, this.t.copy(d.v).normalize());
      this.missileMesh.setMatrixAt(i, this.m.compose(this.t.copy(d.p).addScaledVector(d.v, lag), this.q, this.s.setScalar(1)));
    });
    this.shardMesh.count = this.shards.length;
    this.missileMesh.count = this.missiles.length;
    this.shardMesh.instanceMatrix.needsUpdate = true;
    this.missileMesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    this.bolts.clear();
    this.puffs.clear();
    this.bursts.clear();
    this.shards.length = 0;
    this.missiles.length = 0;
    this.delayed = [];
  }

  dispose(): void {
    this.group.removeFromParent();
    this.disposer.dispose();
  }

  private updateMissiles(dt: number): void {
    const { rng } = this;
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i]!;
      m.age += dt;
      m.v.multiplyScalar(1 + dt * 0.55);
      const speed = m.v.length();
      m.p.addScaledVector(m.v, dt);
      m.trail += speed * dt;
      const spacing = 0.85;
      while (m.trail > spacing) {
        m.trail -= spacing;
        const back = this.t.copy(m.p).addScaledVector(m.v, -(m.trail + 2.2) / speed);
        const w = new Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).multiplyScalar(0.9);
        this.puff(PUFF_EXHAUST, back, w, 0.4, rng.range(0.85, 1.4), rng.range(0.8, 1.25), 1, 4.5, 1);
      }
      if (m.age >= m.life) {
        this.explosion(m.p, 7);
        this.missiles.splice(i, 1);
      }
    }
  }

  private updateShards(dt: number): void {
    const { rng } = this;
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const d = this.shards[i]!;
      d.age += dt;
      d.p.addScaledVector(d.v, dt);
      d.q.premultiply(this.q.setFromAxisAngle(d.axis, d.spin * dt));
      d.smoke += dt;
      if (d.age < 0.9 && d.smoke > 0.045) {
        d.smoke = 0;
        this.puff(PUFF_FIRE, d.p, this.t.copy(d.v).multiplyScalar(0.12), d.size * 0.55, d.size * rng.range(0.9, 1.4), 0.6, 0.85, 2.4, 1);
      }
      if (d.age >= d.life) this.shards.splice(i, 1);
    }
  }

  private randomDirection(out = new Vector3()): Vector3 {
    do out.set(this.rng.range(-1, 1), this.rng.range(-1, 1), this.rng.range(-1, 1));
    while (out.lengthSq() > 1 || out.lengthSq() < 1e-3);
    return out.normalize();
  }

  private addGlow<T extends object>(pool: InstancePool<T>, name: string, vertexShader: string, fragmentShader: string): void {
    const material = this.disposer.add(
      createEffectMaterial({ name, vertexShader, fragmentShader, blend: 'add', side: DoubleSide, uniforms: {} }),
    );
    const mesh = new Mesh(pool.geometry, material);
    mesh.layers.set(RenderLayer.Glow);
    this.addPool(mesh);
  }

  private addPool(mesh: Mesh): void {
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }
}
