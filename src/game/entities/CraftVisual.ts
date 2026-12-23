import { Quaternion, Vector3 } from 'three';
import type { FactionDef } from '@/data/schemas';
import type { Craft } from '../combat/Craft';
import { clamp, damp } from '../core/math';
import type { ShipModel } from '../models/ShipModel';
import type { SharedUniforms } from '../rendering/SharedUniforms';
import { ShipVisual } from './ShipVisual';

/** Distance at which engine flames start to grow, and their largest scale. */
const SWELL_FROM = 130;
const SWELL_MOST = 5;
/** Seconds a dying large ship stays in one piece. */
export const FOUNDER_SECONDS = 3.2;
const AXIS = new Vector3(0, 0, 1);

/** A ShipVisual that follows a simulated craft between fixed steps. */
export class CraftVisual extends ShipVisual {
  /** Interpolated pose of the airframe, without the cosmetic lean. */
  readonly position = new Vector3();
  readonly attitude = new Quaternion();
  private lean = 0;
  private foundering = 0;
  private readonly spin = new Quaternion();
  private readonly roll = new Quaternion();

  constructor(shared: SharedUniforms, readonly craft: Craft, model: ShipModel, faction: FactionDef, objectId: number) {
    super(shared, craft.def, model, faction, { objectId });
  }

  /** Keep the engines visible from `eye`, however far away that is. */
  seenFrom(eye: Vector3): void {
    this.plumes.swell = clamp(this.position.distanceTo(eye) / SWELL_FROM, 1, SWELL_MOST);
  }

  /** A large ship has been destroyed. Let it burn before it goes. */
  founder(): void {
    this.foundering = FOUNDER_SECONDS;
  }

  present(alpha: number, dt: number, leaning = true): void {
    const { craft, root } = this;
    const { flight, previous } = craft;
    if (craft.alive) this.foundering = 0;
    root.visible = craft.alive || this.foundering > 0;
    if (!craft.alive) {
      if (this.foundering <= 0) return;
      this.foundering -= dt;
      root.quaternion.multiply(this.spin.setFromAxisAngle(AXIS, dt * 0.05 * (FOUNDER_SECONDS - this.foundering)));
      this.setEngines(0, 0);
      return;
    }
    this.position.lerpVectors(previous.position, flight.position, alpha);
    this.attitude.slerpQuaternions(previous.quaternion, flight.quaternion, alpha);
    // Lean into yaw. Looks only: the simulation never sees it.
    this.lean = leaning ? damp(this.lean, clamp(flight.angularVelocity.y * 0.42, -0.4, 0.4), 6, dt) : 0;
    root.position.copy(this.position);
    root.quaternion.copy(this.attitude).multiply(this.roll.setFromAxisAngle(AXIS, this.lean));
    this.setEngines(flight.thrust, flight.boostBlend);
    this.turrets?.follow(craft.turrets);
  }
}
