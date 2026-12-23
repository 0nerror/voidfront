import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Object3D, Vector3, type BufferGeometry } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { ships } from '@/data/registry';
import { shipModelFromScene } from '@/game/models/GlbShipSource';
import { block, Body, creaseNormals, lathe, loft, plate, rectRing, signedVolume, transform } from '@/game/models/MeshBuilder';
import { ModelLibrary } from '@/game/models/ModelLibrary';
import { buildAsteroid } from '@/game/models/procedural/asteroid';
import { buildShatteredGate } from '@/game/models/procedural/shatteredGate';
import type { ShipModel } from '@/game/models/ShipModel';
import { decodePaint, encodePaint, paint, paintFromMaterialName, PATTERNS } from '@/game/models/surface';
import { SLOT_NAMES } from '@/data/schemas';
import { Matrix4 } from 'three';

function checkGeometry(g: BufferGeometry): void {
  const p = g.getAttribute('position').array;
  const n = g.getAttribute('normal').array;
  expect(p.length).toBeGreaterThan(0);
  expect(n.length).toBe(p.length);
  expect(g.getAttribute('aSlot').count * 3).toBe(p.length);
  let bad = 0;
  for (let i = 0; i < p.length; i += 3) {
    if (!Number.isFinite(p[i]! + p[i + 1]! + p[i + 2]!)) bad++;
    if (Math.abs(Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) - 1) > 1e-3) bad++;
  }
  expect(bad).toBe(0);
}

describe('modelling kit', () => {
  it('orients solids outward', () => {
    for (const s of [
      block(2, 3, 4, 0.2),
      lathe([[1, 0], [1, 2], [0.5, 3]], 12),
      plate([[0, 0], [2, 0], [2, 1], [0, 1]], 0.2, 0.05),
      plate([[0, 1], [2, 1], [2, 0], [0, 0]], 0.2, 0.05),
      transform(block(1, 1, 1), new Matrix4().makeScale(-1, 1, 1)),
    ]) expect(signedVolume(s)).toBeGreaterThan(0);
    expect(signedVolume(block(2, 3, 4))).toBeCloseTo(24, 1);
  });

  it('keeps cube edges hard and cylinder sides smooth', () => {
    const cube = creaseNormals(block(1, 1, 1), 30).normals;
    for (let i = 0; i < cube.length; i += 3) {
      expect(Math.max(...[0, 1, 2].map((k) => Math.abs(cube[i + k]!)))).toBeGreaterThan(0.99);
    }
    const { positions, normals } = creaseNormals(lathe([[1, 0], [1, 4]], 32), 30);
    for (let i = 0; i < positions.length; i += 3) {
      if (Math.abs(normals[i + 2]!) > 0.5) continue; // caps
      expect(positions[i]! * normals[i]! + positions[i + 1]! * normals[i + 1]!).toBeGreaterThan(0.999);
    }
  });

  it('lays armour outside the hull it conforms to', () => {
    const body = new Body([rectRing(2, 2, 0.4, 0), rectRing(3, 3, 0.6, 4), rectRing(2, 2, 0.4, 8)]);
    const shell = body.shell(0.2, 1.8, 6.6, 8.4, 0.1, 0.05);
    let top = -Infinity;
    for (let i = 1; i < shell.length; i += 3) top = Math.max(top, shell[i]!);
    expect(top).toBeGreaterThan(1.5);
    expect(body.normal(1, 7.5).y).toBeGreaterThan(0.9);
  });

  it('rejects mismatched rings', () => {
    expect(() => loft([rectRing(1, 1, 0.1, 0), rectRing(1, 1, 0.1, 1).slice(1)])).toThrow();
  });
});

describe('surface codes', () => {
  it('round-trips every slot and pattern', () => {
    for (const slot of SLOT_NAMES) for (const pattern of PATTERNS) expect(decodePaint(encodePaint(paint(slot, pattern)))).toEqual({ slot, pattern });
  });
  it('parses GLB material names', () => {
    expect(paintFromMaterialName('Secondary_Panels.003')).toEqual({ slot: 'secondary', pattern: 'panels' });
    expect(() => paintFromMaterialName('Material')).toThrow(/slot name/);
  });
});

describe('ship models', () => {
  const library = new ModelLibrary();
  const built = new Map<string, ShipModel>();
  beforeAll(async () => {
    for (const def of ships.all()) built.set(def.id, await library.load(def));
  });

  it.each(ships.all())('$name is sound and matches its stated length', (def) => {
    const m = built.get(def.id)!;
    checkGeometry(m.geometry);
    const size = m.bounds.getSize(new Vector3());
    expect(Math.abs(size.z - def.lengthMeters) / def.lengthMeters).toBeLessThan(0.05);
    expect(new Set(m.hardpoints.map((h) => h.id)).size).toBe(m.hardpoints.length);
    if (def.class === 'object' || def.class === 'station') return;
    // Kharad ships are lopsided on purpose
    if (def.faction !== 'kharad') expect(Math.abs(m.bounds.min.x + m.bounds.max.x)).toBeLessThan(size.x * 0.02);
    expect(m.nozzles.length).toBeGreaterThan(0);
    expect(m.hardpoints.length).toBeGreaterThan(0);
    for (const n of m.nozzles) expect(n.position.z).toBeGreaterThan(0);
    for (const h of m.hardpoints) expect(h.direction.length()).toBeCloseTo(1);
  });

  it('shares one model per ship definition', async () => {
    const def = ships.get('tcn-halberd');
    expect(await library.load(def)).toBe(built.get(def.id));
  });

  it('builds the Gate and asteroids cleanly', () => {
    checkGeometry(buildShatteredGate());
    checkGeometry(buildAsteroid(3, 2));
  });
});

describe('GLB replacement path', () => {
  const scene = () => {
    const root = new Group();
    const hull = new Mesh(new BoxGeometry(2, 1, 6), new MeshBasicMaterial({ name: 'primary_panels' }));
    const glass = new Mesh(new BoxGeometry(0.5, 0.5, 1), new MeshBasicMaterial({ name: 'glass' }));
    glass.position.set(0, 0.7, -1);
    const marker = (name: string, x: number, y: number, z: number) => {
      const o = new Object3D();
      o.name = name;
      o.position.set(x, y, z);
      return o;
    };
    root.add(hull, glass, marker('hp_gun_left', -1, 0, -3), marker('engine_0', 0, 0, 3), marker('cockpit', 0, 1, -1));
    return root;
  };

  const expectShip = (m: ShipModel) => {
    checkGeometry(m.geometry);
    expect(m.bounds.getSize(new Vector3()).z).toBeCloseTo(12);
    expect(m.hardpoints).toHaveLength(1);
    expect(m.hardpoints[0]).toMatchObject({ id: 'left', kind: 'gun' });
    expect(m.hardpoints[0]!.position.toArray()).toEqual([-2, 0, -6]);
    expect(m.hardpoints[0]!.direction.z).toBeCloseTo(-1);
    expect(m.nozzles[0]!.position.z).toBeCloseTo(6);
    expect(m.cockpit.toArray()).toEqual([0, 2, -2]);
    const slots = new Set(m.geometry.getAttribute('aSlot').array);
    expect(slots).toEqual(new Set([encodePaint(paint('primary', 'panels')), encodePaint(paint('glass'))]));
  };

  it('turns a scene graph into a ShipModel', () => expectShip(shipModelFromScene(scene(), 2)));

  it('survives a real GLB export and load', async () => {
    // Node has Blob but not FileReader, which the exporter uses to read its own buffers.
    class NodeFileReader {
      result: ArrayBuffer | null = null;
      onloadend: (() => void) | null = null;
      readAsArrayBuffer(blob: Blob): void {
        void blob.arrayBuffer().then((b) => {
          this.result = b;
          this.onloadend?.();
        });
      }
    }
    Object.assign(globalThis, { FileReader: NodeFileReader });
    const glb = (await new GLTFExporter().parseAsync(scene(), { binary: true })) as ArrayBuffer;
    const gltf = await new GLTFLoader().parseAsync(glb, '');
    expectShip(shipModelFromScene(gltf.scene, 2));
  });
});
