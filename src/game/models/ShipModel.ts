import { Box3, type BufferGeometry, type Vector3 } from 'three';

export type HardpointKind = 'gun' | 'missile' | 'turret' | 'torpedo';

export interface Hardpoint {
  id: string;
  kind: HardpointKind;
  position: Vector3;
  /** Unit vector, ship space. */
  direction: Vector3;
  /** Turrets: which way is up from the deck, and how large to draw it. */
  up?: Vector3;
  size?: number;
}

export interface EngineNozzle {
  position: Vector3;
  /** Multiplies the ship definition's plume size. */
  scale: number;
}

/**
 * What the game needs from a ship, whatever produced it. Ship space: -Z forward, +Y up,
 * +X starboard, metres. Procedural builders and the GLB importer both return this, so
 * replacing one with the other never touches gameplay or rendering code.
 */
export interface ShipModel {
  geometry: BufferGeometry;
  hardpoints: Hardpoint[];
  nozzles: EngineNozzle[];
  /** Pilot's eye point for the cockpit camera. */
  cockpit: Vector3;
  bounds: Box3;
}
