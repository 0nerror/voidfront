import type { Vector3 } from 'three';
import type { GunDef, MissileDef } from '@/data/schemas';
import type { Medal } from '../flight/NavCourse';
import type { Craft } from './Craft';

/** Everything the simulation tells the outside world. Rendering, sound and UI only listen. */
export type SimEvent =
  | { type: 'impact'; craft: Craft; point: Vector3; normal: Vector3; speed: number; shielded: boolean }
  | { type: 'destroyed'; craft: Craft; by: Craft | null; position: Vector3; velocity: Vector3 }
  | { type: 'respawned' }
  | { type: 'recalled' }
  | { type: 'gate'; index: number; time: number }
  | { type: 'finish'; time: number; medal: Medal | null; record: boolean }
  | { type: 'shot'; craft: Craft; weapon: GunDef; position: Vector3 }
  | { type: 'launch'; craft: Craft; weapon: MissileDef; position: Vector3 }
  | { type: 'hit'; craft: Craft; by: Craft; point: Vector3; shielded: boolean; weapon: GunDef }
  | { type: 'ricochet'; point: Vector3; normal: Vector3; weapon: GunDef }
  | { type: 'detonation'; position: Vector3; weapon: MissileDef; velocity: Vector3 }
  | { type: 'decoy'; craft: Craft; position: Vector3 }
  /** Guns out of energy, and a missile that would not fire. */
  | { type: 'dry'; craft: Craft }
  | { type: 'refused'; craft: Craft }
  | { type: 'wave'; index: number; count: number; total: number }
  | { type: 'resupply' }
  | { type: 'over'; result: EncounterResult };

export interface EncounterResult {
  won: boolean;
  time: number;
  kills: number;
  shots: number;
  hits: number;
  /** Fraction of hull left. */
  hull: number;
}
