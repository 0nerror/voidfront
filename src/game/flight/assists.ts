import { Vector3, type Quaternion } from 'three';
import { clamp } from '../core/math';
import type { FlightControls } from '../physics/FlightModel';

const side = new Vector3();
const nose = new Vector3();

/** Roll toward the sector's horizon when the pilot is not rolling. Fades out near vertical. */
export function autoLevel(controls: FlightControls, attitude: Quaternion): void {
  if (controls.roll !== 0 || controls.glide) return;
  side.set(1, 0, 0).applyQuaternion(attitude);
  nose.set(0, 0, -1).applyQuaternion(attitude);
  const inverted = attitude.x ** 2 + attitude.z ** 2 > 0.5; // ship's up points below the horizon
  const tilt = inverted ? Math.sign(side.y || 1) : side.y;
  controls.roll = clamp(tilt * 1.6, -0.6, 0.6) * clamp(1.6 - Math.abs(nose.y) * 1.8, 0, 1);
}
