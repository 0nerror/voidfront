import { CatmullRomCurve3, Matrix4, Quaternion, Vector3 } from 'three';
import { clamp, damp } from '../core/math';

const UP = new Vector3(0, 1, 0);

/**
 * Scripted flight for the graphics lab only. It exists to exercise the camera, plumes and
 * dust with believable motion; Phase 2 replaces it with real flight physics.
 */
export class DemoFlight {
  readonly path: CatmullRomCurve3;
  readonly length: number;
  readonly position = new Vector3();
  readonly quaternion = new Quaternion();
  readonly velocity = new Vector3();
  readonly previous = { position: new Vector3(), quaternion: new Quaternion() };
  throttle = 0.65;
  boost = 0;
  boostHeld = false;
  cruise = 100;
  private distance = 0;
  private bank = 0;
  private time = 0;
  private readonly tangent = new Vector3();
  private readonly ahead = new Vector3();
  private readonly eye = new Matrix4();
  private readonly roll = new Quaternion();
  private readonly origin = new Vector3();

  constructor() {
    this.path = new CatmullRomCurve3(
      [
        [0, 0, 700], [10, 6, 200], [-20, 14, -350], [20, 2, -900], [60, -20, -1450],
        [330, 10, -1880], [760, 60, -1800], [1010, 70, -1300], [1040, 20, -650],
        [1000, -30, 0], [930, -20, 620], [640, 10, 1080], [230, 0, 1100],
      ].map(([x, y, z]) => new Vector3(x, y, z)),
      true,
      'centripetal',
    );
    this.path.arcLengthDivisions = 600;
    this.length = this.path.getLength();
    this.reset(0, 100);
  }

  reset(start: number, speed: number): void {
    this.distance = start * this.length;
    this.cruise = speed;
    this.bank = 0;
    this.boost = 0;
    this.time = 0;
    this.pose(0);
    this.previous.position.copy(this.position);
    this.previous.quaternion.copy(this.quaternion);
  }

  fixedUpdate(dt: number): void {
    this.previous.position.copy(this.position);
    this.previous.quaternion.copy(this.quaternion);
    this.time += dt;
    this.boost = damp(this.boost, this.boostHeld ? 1 : 0, this.boostHeld ? 4.5 : 2.2, dt);
    this.throttle = damp(this.throttle, clamp(0.42 + this.cruise / 330 + this.boost * 0.4, 0, 1), 3, dt);
    this.distance = (this.distance + this.cruise * (1 + this.boost * 1.7) * dt) % this.length;
    this.pose(dt);
    if (dt > 0) this.velocity.copy(this.position).sub(this.previous.position).divideScalar(dt);
  }

  private pose(dt: number): void {
    const u = this.distance / this.length;
    this.path.getPointAt(u, this.position);
    this.path.getTangentAt(u, this.tangent);
    this.path.getTangentAt((u + 60 / this.length) % 1, this.ahead);
    // Lean into the turn: signed horizontal curvature drives the bank angle
    const turn = this.tangent.x * this.ahead.z - this.tangent.z * this.ahead.x;
    const target = clamp(-turn * 7, -1.15, 1.15) + Math.sin(this.time * 0.7) * 0.05;
    this.bank = dt > 0 ? damp(this.bank, target, 1.8, dt) : target;
    this.eye.lookAt(this.origin, this.tangent, UP); // Matrix4.lookAt aims -Z along the tangent
    this.quaternion.setFromRotationMatrix(this.eye);
    this.quaternion.multiply(this.roll.setFromAxisAngle(this.ahead.set(0, 0, 1), this.bank));
    this.position.y += Math.sin(this.time * 0.9) * 0.35;
  }
}
