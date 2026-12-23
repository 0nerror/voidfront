import type { ShipDef } from '@/data/schemas';
import type { CapitalShape, FighterShape } from '@/data/shapes';
import type { ShipModel } from '../ShipModel';
import { ancientCapital, ancientFighter } from './ancient';
import { kharadCapital, kharadFighter } from './kharad';
import { objectModel } from './objects';
import { sylariCapital, sylariFighter } from './sylari';
import { terranCapital, terranFighter } from './terran';
import { veyrCapital, veyrFighter } from './veyr';

type Kit = Extract<ShipDef['model'], { kind: 'kit' }>;

const FIGHTERS: Record<Kit['style'], (s: FighterShape) => ShipModel> = {
  terran: terranFighter, veyr: veyrFighter, sylari: sylariFighter, kharad: kharadFighter, ancient: ancientFighter,
};
const CAPITALS: Record<Kit['style'], (s: CapitalShape) => ShipModel> = {
  terran: terranCapital, veyr: veyrCapital, sylari: sylariCapital, kharad: kharadCapital, ancient: ancientCapital,
};

export function buildFromKit({ style, shape }: Kit): ShipModel {
  if (shape.kind === 'fighter') return FIGHTERS[style](shape);
  if (shape.kind === 'capital') return CAPITALS[style](shape);
  return objectModel(shape);
}
