import { ShaderChunk } from 'three';
import ink from './chunk_ink.glsl?raw';
import noise from './chunk_noise.glsl?raw';
import shadow from './chunk_shadow.glsl?raw';
import toon from './chunk_toon.glsl?raw';

/** Register shared GLSL so `#include <vf_*>` resolves through Three's own preprocessor. */
Object.assign(ShaderChunk as Record<string, string>, {
  vf_noise: noise,
  vf_ink: ink,
  vf_toon: toon,
  vf_shadow: shadow,
});

export { default as atmosphereFrag } from './atmosphere.frag.glsl?raw';
export { default as bloomDownFrag } from './bloomDown.frag.glsl?raw';
export { default as bloomUpFrag } from './bloomUp.frag.glsl?raw';
export { default as boltFrag } from './bolt.frag.glsl?raw';
export { default as boltVert } from './bolt.vert.glsl?raw';
export { default as burstFrag } from './burst.frag.glsl?raw';
export { default as burstVert } from './burst.vert.glsl?raw';
export { default as depthFrag } from './depth.frag.glsl?raw';
export { default as depthVert } from './depth.vert.glsl?raw';
export { default as dustFrag } from './dust.frag.glsl?raw';
export { default as dustVert } from './dust.vert.glsl?raw';
export { default as flareFrag } from './flare.frag.glsl?raw';
export { default as flareVert } from './flare.vert.glsl?raw';
export { default as fullscreenVert } from './fullscreen.vert.glsl?raw';
export { default as gradeFrag } from './grade.frag.glsl?raw';
export { default as inkFrag } from './ink.frag.glsl?raw';
export { default as membraneFrag } from './membrane.frag.glsl?raw';
export { default as navGateFrag } from './navGate.frag.glsl?raw';
export { default as navGateVert } from './navGate.vert.glsl?raw';
export { default as nebulaBakeFrag } from './nebulaBake.frag.glsl?raw';
export { default as planetFrag } from './planet.frag.glsl?raw';
export { default as plumeFrag } from './plume.frag.glsl?raw';
export { default as plumeVert } from './plume.vert.glsl?raw';
export { default as puffFrag } from './puff.frag.glsl?raw';
export { default as puffVert } from './puff.vert.glsl?raw';
export { default as ringFrag } from './ring.frag.glsl?raw';
export { default as skyFrag } from './sky.frag.glsl?raw';
export { default as skyVert } from './sky.vert.glsl?raw';
export { default as starFrag } from './star.frag.glsl?raw';
export { default as starVert } from './star.vert.glsl?raw';
export { default as sunFrag } from './sun.frag.glsl?raw';
export { default as toonFrag } from './toon.frag.glsl?raw';
export { default as toonVert } from './toon.vert.glsl?raw';
export { default as worldVert } from './world.vert.glsl?raw';
