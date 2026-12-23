import type { Vector3 } from 'three';
import type { GunDef, MissileDef } from '@/data/schemas';
import type { Medal } from '../flight/NavCourse';
import type { MissionResult } from '../mission/Mission';
import type { Craft, Part } from './Craft';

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
  /** Systems knocked out by ion or EMP. */
  | { type: 'disrupted'; craft: Craft }
  /** A system or turret of a large ship destroyed. */
  | { type: 'part'; craft: Craft; part: Part; by: Craft | null; position: Vector3 }
  /** A ship came into the sector, or left it. */
  | { type: 'arrived'; craft: Craft; position: Vector3 }
  | { type: 'departed'; craft: Craft; position: Vector3 }
  /** `idle` is conversation that may be skipped; `distress` comes from a ship being torn up. */
  | { type: 'say'; who: string; text: string; idle?: boolean; distress?: boolean }
  | { type: 'objective'; id: string; text: string; state: 'new' | 'done' | 'failed'; optional: boolean }
  | { type: 'mission-over'; result: MissionResult }
  | { type: 'wave'; index: number; count: number; total: number }
  /** The player was rearmed: between waves, or alongside a carrier. */
  | { type: 'resupply'; from?: Craft }
  /** The player is out of missiles, and this ship could rearm them. */
  | { type: 'deck'; ship: Craft }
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
