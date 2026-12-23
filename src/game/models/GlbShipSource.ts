import {
  BufferAttribute,
  BufferGeometry,
  Matrix3,
  Vector3,
  type Material,
  type Mesh,
  type Object3D,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { encodePaint, paintFromMaterialName } from './surface';
import type { EngineNozzle, Hardpoint, HardpointKind, ShipModel } from './ShipModel';

const HARDPOINT = /^hp_(gun|missile|turret|torpedo)_(.+)$/;

/**
 * Artist contract for GLB ships (documented in DEVELOPMENT.md):
 *   materials  named `<slot>` or `<slot>_<pattern>`; textures are ignored, the toon shader paints
 *   empties    `hp_<kind>_<id>` aimed down local -Z, `engine_<n>` (scale.x = nozzle size), `cockpit`
 */
export function shipModelFromScene(root: Object3D, scale = 1): ShipModel {
  root.scale.multiplyScalar(scale);
  root.updateMatrixWorld(true);
  const parts: BufferGeometry[] = [];
  const hardpoints: Hardpoint[] = [];
  const nozzles: EngineNozzle[] = [];
  const cockpit = new Vector3();
  let hasCockpit = false;

  root.traverse((node) => {
    const mesh = node as Mesh;
    if (mesh.isMesh) {
      parts.push(bakeMesh(mesh));
      return;
    }
    const match = HARDPOINT.exec(node.name);
    if (match) {
      hardpoints.push({
        id: match[2]!,
        kind: match[1] as HardpointKind,
        position: node.getWorldPosition(new Vector3()),
        direction: new Vector3(0, 0, -1).transformDirection(node.matrixWorld),
      });
    } else if (node.name.startsWith('engine_')) {
      nozzles.push({ position: node.getWorldPosition(new Vector3()), scale: node.scale.x });
    } else if (node.name === 'cockpit') {
      node.getWorldPosition(cockpit);
      hasCockpit = true;
    }
  });

  if (parts.length === 0) throw new Error('GLB ship contains no meshes');
  const geometry = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const bounds = geometry.boundingBox!.clone();
  if (!hasCockpit) bounds.getCenter(cockpit).setY(bounds.max.y);
  return { geometry, hardpoints, nozzles, cockpit, bounds };
}

export async function loadGlbShip(url: string, scale: number): Promise<ShipModel> {
  const gltf = await new GLTFLoader().loadAsync(url);
  return shipModelFromScene(gltf.scene, scale);
}

/** Bake world transform and per-material paint codes into position / normal / aSlot. */
function bakeMesh(mesh: Mesh): BufferGeometry {
  const source = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  if (!source.getAttribute('normal')) source.computeVertexNormals();
  const out = new BufferGeometry();
  const position = source.getAttribute('position').clone() as BufferAttribute;
  const normal = source.getAttribute('normal').clone() as BufferAttribute;
  position.applyMatrix4(mesh.matrixWorld);
  normal.applyNormalMatrix(new Matrix3().getNormalMatrix(mesh.matrixWorld));
  const slots = new Float32Array(position.count);
  const materials: Material[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  // Groups only mean anything alongside a material array; a lone material covers the whole mesh
  const groups = Array.isArray(mesh.material) && source.groups.length > 0 ? source.groups : [{ start: 0, count: position.count, materialIndex: 0 }];
  for (const g of groups) {
    const material = materials[g.materialIndex ?? 0];
    if (!material) throw new Error(`Mesh "${mesh.name}" references a missing material`);
    slots.fill(encodePaint(paintFromMaterialName(material.name)), g.start, g.start + g.count);
  }
  out.setAttribute('position', position);
  out.setAttribute('normal', normal);
  out.setAttribute('aSlot', new BufferAttribute(slots, 1));
  source.dispose();
  return out;
}
