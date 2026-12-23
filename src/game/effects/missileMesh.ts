import type { BufferGeometry } from 'three';
import { at, block, MeshBuilder } from '../models/MeshBuilder';
import { paint } from '../models/surface';

/** One missile, 2.4 m long, nose along -Z. */
export const buildMissile = (): BufferGeometry =>
  new MeshBuilder()
    .add(block(0.36, 0.36, 2.4, 0.12), paint('primary'))
    .add(block(0.3, 0.3, 0.8, 0.12, 1.15), paint('accent'), { at: at(0, 0, -1.5) })
    .add(block(1.2, 0.05, 0.6, 0.02), paint('metal'), { at: at(0, 0, 0.9) })
    .add(block(0.05, 1.2, 0.6, 0.02), paint('metal'), { at: at(0, 0, 0.9) })
    .add(block(0.24, 0.24, 0.1, 0.05), paint('glow'), { at: at(0, 0, 1.24) })
    .build();
