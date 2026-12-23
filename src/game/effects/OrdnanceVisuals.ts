import { Color, CylinderGeometry, DoubleSide, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import type { Livery } from '@/data/schemas';
import type { Missile, Ordnance } from '../combat/Ordnance';
import { Disposer, type Disposable } from '../core/Disposer';
import { Random } from '../core/random';
import { createEffectMaterial } from '../rendering/materials/effectMaterial';
import { ToonMaterial } from '../rendering/materials/ToonMaterial';
import { RenderLayer } from '../rendering/RenderLayers';
import type { SharedUniforms } from '../rendering/SharedUniforms';
import { boltFrag, boltVert } from '../shaders';
import { PUFF_EXHAUST, PUFF_FIRE, type EffectsSystem } from './EffectsSystem';
import { InstancePool } from './InstancePool';
import { buildMissile } from './missileMesh';

const MAX_STREAKS = 700;
const MAX_MISSILES = 32;
const TRAIL_SPACING = 1.5;
const MISSILE_SCALE = 1.35;
/** Distance at which bolts start to be drawn thicker, and the most they grow. */
const THIN_FROM = 45;
const THICKEST = 7;
const FLAME = new Color('#ffb04a');
const FLARE = new Color('#ffe08a');
const FORWARD = new Vector3(0, 0, -1);

/**
 * Draws what Ordnance simulates: one streak per bolt, one body, flame and trail per missile.
 * Reads positions every frame and owns none, so what you see is what can hit you.
 */
export class OrdnanceVisuals implements Disposable {
  readonly group = new Group();
  private readonly disposer = new Disposer();
  private readonly streaks: InstancePool<object>;
  private readonly bodies: InstancedMesh;
  private readonly colors = new Map<string, Color>();
  private readonly trail = new WeakMap<Missile, number>();
  private readonly rng = new Random(77);
  private flicker = 0;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly s = new Vector3().setScalar(MISSILE_SCALE);
  private readonly p = new Vector3();
  private readonly v = new Vector3();

  constructor(
    shared: SharedUniforms,
    livery: Livery,
    private readonly ordnance: Ordnance,
    private readonly effects: EffectsSystem,
  ) {
    const tube = new CylinderGeometry(1, 1, 1, 10, 9, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    this.streaks = this.disposer.add(new InstancePool<object>(tube, MAX_STREAKS, { aHead: 4, aDir: 4, aTint: 4 }, () => ({})));
    const glow = this.disposer.add(
      createEffectMaterial({ name: 'Ordnance', vertexShader: boltVert, fragmentShader: boltFrag, blend: 'add', side: DoubleSide, uniforms: {} }),
    );
    const mesh = new Mesh(this.streaks.geometry, glow);
    mesh.layers.set(RenderLayer.Glow);
    mesh.frustumCulled = false;
    const paint = this.disposer.add(new ToonMaterial(shared, { livery, inkClass: 'fighter', panelScale: 0.5, panelLine: 0.01, objectId: 11 }));
    this.bodies = this.disposer.add(new InstancedMesh(this.disposer.add(buildMissile()), paint, MAX_MISSILES));
    this.bodies.frustumCulled = false;
    this.bodies.count = 0;
    this.group.add(mesh, this.bodies);
  }

  /** Lay smoke and flare light. Once per simulation step. */
  step(dt: number): void {
    const { effects, rng, v, p } = this;
    for (const m of this.ordnance.missiles) {
      let gap = (this.trail.get(m) ?? 0) + m.speed * dt;
      for (; gap > TRAIL_SPACING; gap -= TRAIL_SPACING) {
        p.copy(m.position).addScaledVector(m.velocity, -(gap + 2.4) / m.speed);
        v.set(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).multiplyScalar(0.8);
        effects.puff(PUFF_EXHAUST, p, v, 0.4, rng.range(0.9, 1.5), rng.range(0.7, 1.1), 1, 4.5, 1);
      }
      this.trail.set(m, gap);
    }
    this.flicker += dt;
    if (this.flicker < 0.05) return;
    this.flicker = 0;
    for (const d of this.ordnance.decoys) {
      effects.burst(d.position, 2, 5, 3, 0.1, FLARE, 0.9);
      v.set(rng.range(-2, 2), rng.range(-2, 2), rng.range(-2, 2));
      effects.puff(PUFF_FIRE, d.position, v, 0.5, 1.1, 0.5, 1.1, 1.8, 1.5);
    }
  }

  /** `lag` is how many seconds the drawn frame trails the simulation (<= 0). `eye` is the camera. */
  sync(lag: number, eye: Vector3): void {
    const { bolts, missiles, decoys } = this.ordnance;
    const drawn = Math.min(missiles.length, MAX_MISSILES);
    const shots = Math.min(bolts.length, MAX_STREAKS - drawn - decoys.length);
    this.streaks.count = shots + drawn;
    this.streaks.upload((_, i, a) => {
      const head = a.aHead!;
      const dir = a.aDir!;
      const tint = a.aTint!;
      const o = i * 4;
      if (i < shots) {
        const b = bolts[i]!;
        const { radius, length, color } = b.weapon.bolt;
        this.p.copy(b.position).addScaledVector(b.velocity, lag).toArray(head, o);
        // From the cockpit your own fire is seen end-on: thicken it with distance or it vanishes
        head[o + 3] = radius * Math.max(1, Math.min(this.p.distanceTo(eye) / THIN_FROM, THICKEST));
        b.direction.toArray(dir, o);
        dir[o + 3] = Math.min(length, Math.max(1, (b.age + lag) * b.weapon.speed)); // no tail behind the muzzle
        this.color(color).toArray(tint, o);
        tint[o + 3] = Math.min(1, (b.life - b.age) * 10);
        return;
      }
      const m = missiles[i - shots]!;
      this.v.copy(m.velocity).normalize();
      this.p.copy(m.position).addScaledVector(m.velocity, lag).addScaledVector(this.v, -1.7).toArray(head, o);
      head[o + 3] = 0.3;
      this.v.toArray(dir, o);
      dir[o + 3] = 5;
      FLAME.toArray(tint, o);
      tint[o + 3] = 1;
    });
    for (let i = 0; i < drawn; i++) {
      const m = missiles[i]!;
      this.q.setFromUnitVectors(FORWARD, this.v.copy(m.velocity).normalize());
      this.bodies.setMatrixAt(i, this.m.compose(this.p.copy(m.position).addScaledVector(m.velocity, lag), this.q, this.s));
    }
    this.bodies.count = drawn;
    this.bodies.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.disposer.dispose();
  }

  private color(hex: string): Color {
    let c = this.colors.get(hex);
    if (!c) this.colors.set(hex, (c = new Color(hex)));
    return c;
  }
}
