import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { clamp, damp, dampQuat, dampVec, smoothstep } from '../../core/math';

export interface CameraSubject {
  position: Vector3;
  quaternion: Quaternion;
  /** 0..1 */
  boost: number;
}

export interface OrbitShot {
  kind: 'orbit';
  distance: number;
  /** radians; yaw 0 looks at the subject from behind (+Z) */
  yaw: number;
  pitch: number;
  fov: number;
  minDistance: number;
  maxDistance: number;
  drift: number;
}

export interface ChaseShot {
  kind: 'chase';
  /** Offset in subject space. */
  offset: Vector3;
  /** Aim point in subject space. */
  look: Vector3;
  fov: number;
  /** How quickly the camera turns with the subject. Higher is tighter. */
  follow?: number;
  /** Most the camera may trail the subject's heading, radians. Keeps hard turns in frame. */
  maxLag?: number;
}

export interface CockpitShot {
  kind: 'cockpit';
  /** Pilot's eye in subject space. */
  eye: Vector3;
  fov: number;
}

export type Shot = OrbitShot | ChaseShot | CockpitShot;

const UP = new Vector3(0, 1, 0);
const BOOST_FOV = { chase: 13, cockpit: 9, orbit: 4 } as const;

/**
 * Owns the camera. Shots describe intent; the rig handles smoothing, boost response and
 * shake. Position lags the subject less than aim does, which makes turns feel weighty
 * without ever losing the ship from frame.
 */
export class CameraRig {
  readonly camera = new PerspectiveCamera(50, 1, 0.3, 24000);
  private shot: Shot = { kind: 'chase', offset: new Vector3(0, 4, 18), look: new Vector3(0, 1, -30), fov: 55 };
  private yaw = 0;
  private pitch = 0;
  private distance = 10;
  private goalYaw = 0;
  private goalPitch = 0;
  private goalDistance = 10;
  private trauma = 0;
  private time = 0;
  private boost = 0;
  private reach = 1;
  private snap = true;
  /** 0..1 user preference. */
  shakeScale = 1;
  private readonly orientation = new Quaternion();
  private readonly lastSubject = new Vector3();
  private readonly offset = new Vector3();
  private readonly aim = new Vector3();
  private readonly goal = new Vector3();
  private readonly up = new Vector3();

  setShot(shot: Shot): void {
    this.shot = shot;
    this.snap = true;
    if (shot.kind === 'orbit') {
      this.yaw = this.goalYaw = shot.yaw;
      this.pitch = this.goalPitch = shot.pitch;
      this.distance = this.goalDistance = shot.distance;
    } else {
      this.yaw = this.goalYaw = 0;
      this.pitch = this.goalPitch = 0;
    }
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
  }

  /** User drag. In chase view this is a temporary glance that springs back. */
  rotateBy(dx: number, dy: number): void {
    this.goalYaw -= dx;
    this.goalPitch = clamp(this.goalPitch + dy, -1.35, 1.35);
  }

  zoomBy(factor: number): void {
    if (this.shot.kind !== 'orbit') return;
    this.goalDistance = clamp(this.goalDistance * factor, this.shot.minDistance, this.shot.maxDistance);
  }

  /** 0..1. Shake scales with the square, so small hits stay small. */
  addTrauma(amount: number): void {
    this.trauma = clamp(this.trauma + amount, 0, 1);
  }

  update(dt: number, subject: CameraSubject, dragging: boolean): void {
    const { camera, shot } = this;
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.1);
    this.boost = damp(this.boost, subject.boost, 3.2, dt);
    // Narrow windows get a wider lens and more room so the ship still fits
    const narrow = smoothstep(1.5, 0.55, camera.aspect);
    this.reach = 1 + narrow * 0.4;
    if (shot.kind === 'orbit') this.updateOrbit(shot, dt, subject, dragging);
    else if (shot.kind === 'chase') this.updateChase(shot, dt, subject, dragging);
    else this.updateCockpit(shot, dt, subject);

    camera.fov = shot.fov + narrow * 18 + this.boost * BOOST_FOV[shot.kind];
    const shake = (this.trauma ** 2 + (shot.kind === 'orbit' ? 0 : this.boost * 0.018)) * this.shakeScale;
    if (shake > 1e-4) {
      const t = this.time * 24;
      camera.rotateX(Math.sin(t * 1.13 + 1.7) * Math.sin(t * 0.71) * shake * 0.034);
      camera.rotateY(Math.sin(t * 0.97 + 4.1) * Math.sin(t * 0.63) * shake * 0.034);
      camera.rotateZ(Math.sin(t * 1.31) * Math.sin(t * 0.55 + 2) * shake * 0.05);
    }
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    this.lastSubject.copy(subject.position);
    this.snap = false;
  }

  private updateOrbit(shot: OrbitShot, dt: number, subject: CameraSubject, dragging: boolean): void {
    if (!dragging) this.goalYaw += shot.drift * dt;
    this.yaw = damp(this.yaw, this.goalYaw, 9, dt);
    this.pitch = damp(this.pitch, this.goalPitch, 9, dt);
    this.distance = damp(this.distance, this.goalDistance, 8, dt);
    // Follow heading softly so a banking subject visibly banks inside the frame
    if (this.snap) this.orientation.copy(subject.quaternion);
    else dampQuat(this.orientation, subject.quaternion, 2.2, dt);
    this.offset
      .set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch))
      .multiplyScalar(this.distance * this.reach)
      .applyQuaternion(this.orientation);
    this.camera.position.copy(subject.position).add(this.offset);
    this.camera.up.copy(UP).applyQuaternion(this.orientation);
    this.camera.lookAt(subject.position);
  }

  private updateChase(shot: ChaseShot, dt: number, subject: CameraSubject, dragging: boolean): void {
    if (!dragging) {
      this.goalYaw = damp(this.goalYaw, 0, 2.5, dt);
      this.goalPitch = damp(this.goalPitch, 0, 2.5, dt);
    }
    this.yaw = damp(this.yaw, this.goalYaw, 10, dt);
    this.pitch = damp(this.pitch, this.goalPitch, 10, dt);
    if (this.snap) this.orientation.copy(subject.quaternion);
    else dampQuat(this.orientation, subject.quaternion, shot.follow ?? 3.4, dt);

    const lag = this.orientation.angleTo(subject.quaternion);
    if (shot.maxLag && lag > shot.maxLag) this.orientation.rotateTowards(subject.quaternion, lag - shot.maxLag);

    this.goal.copy(shot.offset).multiplyScalar(this.reach);
    this.goal.z += this.boost * 3.6;
    this.goal.applyAxisAngle(UP, this.yaw);
    this.goal.y += Math.sin(this.pitch) * shot.offset.z;
    this.goal.applyQuaternion(this.orientation).add(subject.position);
    if (this.snap) this.camera.position.copy(this.goal);
    else {
      // Carry the camera with the subject first, then smooth only the residual
      this.camera.position.add(this.aim.copy(subject.position).sub(this.lastSubject));
      dampVec(this.camera.position, this.goal, (shot.follow ?? 3.4) * 2, dt);
    }
    this.aim.copy(shot.look).applyAxisAngle(UP, this.yaw * 0.85).applyQuaternion(this.orientation).add(subject.position);
    this.up.copy(UP).applyQuaternion(this.orientation);
    this.camera.up.copy(this.up);
    this.camera.lookAt(this.aim);
  }

  /** Bolted to the airframe, with the pilot's head trailing hard turns by a few degrees. */
  private updateCockpit(shot: CockpitShot, dt: number, subject: CameraSubject): void {
    if (this.snap) this.orientation.copy(subject.quaternion);
    else dampQuat(this.orientation, subject.quaternion, 26, dt);
    this.camera.position.copy(shot.eye);
    this.camera.position.z += this.boost * 0.06;
    this.camera.position.applyQuaternion(subject.quaternion).add(subject.position);
    this.camera.quaternion.copy(this.orientation);
  }
}
