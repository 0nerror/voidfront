import {
  AddEquation,
  CustomBlending,
  FrontSide,
  GLSL3,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  type IUniform,
  type Side,
} from 'three';

export interface EffectMaterialOptions {
  name: string;
  vertexShader: string;
  fragmentShader: string;
  uniforms: Record<string, IUniform>;
  /** 'add': rgb adds light, alpha adds heat distortion. 'over': premultiplied alpha. */
  blend: 'add' | 'over';
  side?: Side;
  depthTest?: boolean;
}

/** Light-emitting effects share one blending contract so the heat channel stays meaningful. */
export function createEffectMaterial(o: EffectMaterialOptions): ShaderMaterial {
  const material = new ShaderMaterial({
    name: o.name,
    glslVersion: GLSL3,
    vertexShader: o.vertexShader,
    fragmentShader: o.fragmentShader,
    transparent: true,
    depthWrite: false,
    depthTest: o.depthTest ?? true,
    side: o.side ?? FrontSide,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: o.blend === 'add' ? OneFactor : OneMinusSrcAlphaFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneFactor,
  });
  material.uniforms = o.uniforms;
  return material;
}
