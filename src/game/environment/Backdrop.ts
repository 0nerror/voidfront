import {
  BackSide,
  Color,
  DoubleSide,
  Euler,
  GLSL3,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  type IUniform,
} from 'three';
import type { EnvironmentDef, FactionDef, PlanetDef } from '@/data/schemas';
import { Disposer, type Disposable } from '../core/Disposer';
import { Random } from '../core/random';
import { buildShatteredGate } from '../models/procedural/shatteredGate';
import { createEffectMaterial } from '../rendering/materials/effectMaterial';
import { ToonMaterial } from '../rendering/materials/ToonMaterial';
import type { SharedUniforms } from '../rendering/SharedUniforms';
import {
  atmosphereFrag,
  membraneFrag,
  planetFrag,
  ringFrag,
  skyFrag,
  skyVert,
  starFrag,
  starVert,
  sunFrag,
  worldVert,
} from '../shaders';

/** Backdrop units are arbitrary; this lifts them past every world object in the ink buffer. */
const BACKDROP_DEPTH = 50;

/** Everything too far away to fly to: sky, stars, sun, planets and the Gate. */
export class Backdrop implements Disposable {
  readonly group = new Group();
  private readonly disposer = new Disposer();
  private sun!: Mesh;
  private gate: Group | null = null;

  constructor(
    private readonly shared: SharedUniforms,
    def: EnvironmentDef,
    gateLivery: FactionDef['livery'],
  ) {
    this.addSky();
    this.addStars(def.stars);
    this.addSun(def.sun);
    for (const planet of def.planets) this.addPlanet(planet);
    if (def.gate) this.addGate(def.gate, gateLivery);
  }

  update(dt: number): void {
    this.sun.position.copy(this.shared.light.uSunDir.value).multiplyScalar(900);
    this.sun.lookAt(0, 0, 0);
    if (this.gate) this.gate.rotateZ(dt * 0.004);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.disposer.dispose();
  }

  private addSky(): void {
    const geometry = this.disposer.add(new SphereGeometry(1, 24, 16));
    const material = this.disposer.add(
      new ShaderMaterial({ name: 'Sky', glslVersion: GLSL3, vertexShader: skyVert, fragmentShader: skyFrag, side: BackSide, depthWrite: false, depthTest: false }),
    );
    material.uniforms = { uSkyCube: this.shared.sky.uSkyCube, uTint: this.shared.sky.uTint };
    this.addMesh(new Mesh(geometry, material), -10);
  }

  private addStars(def: EnvironmentDef['stars']): void {
    const rng = new Random(def.seed);
    const total = def.count + def.heroCount;
    const star = new Float32Array(total * 4);
    const tint = new Float32Array(total * 4);
    const color = new Color();
    const palette = ['#ffffff', '#bfe3ff', '#8fc6ff', '#ffe3b8', '#ffb98a', '#e6c4ff'];
    const dir = new Vector3();
    for (let i = 0; i < total; i++) {
      const hero = i >= def.count;
      do dir.set(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1));
      while (dir.lengthSq() > 1 || dir.lengthSq() < 1e-4);
      dir.normalize();
      // Squash a share of the field toward a galactic plane so density varies
      if (!hero && rng.next() < 0.45) dir.set(dir.x, dir.y * 0.28 + dir.x * 0.25, dir.z).normalize();
      const m = Math.pow(rng.next(), 7);
      const size = hero ? rng.range(13, 38) : 1.0 + m * 2.4;
      star.set([dir.x, dir.y, dir.z, size], i * 4);
      color.set(rng.pick(palette)).multiplyScalar(hero ? 1.6 : 0.55 + m * 1.5 + rng.next() * 0.5);
      tint.set([color.r, color.g, color.b, hero ? 1 : 0], i * 4);
    }
    const plane = new PlaneGeometry(1, 1);
    const geometry = this.disposer.add(new InstancedBufferGeometry());
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.getAttribute('position'));
    geometry.setAttribute('aStar', new InstancedBufferAttribute(star, 4));
    geometry.setAttribute('aTint', new InstancedBufferAttribute(tint, 4));
    geometry.instanceCount = total;
    this.addGlow(geometry, 'Stars', starVert, starFrag, { ...this.shared.frame }, 'add', -9);
  }

  private addSun(def: EnvironmentDef['sun']): void {
    const geometry = this.disposer.add(new PlaneGeometry(1, 1));
    this.sun = this.addGlow(geometry, 'Sun', worldVert, sunFrag, {
      uColor: { value: new Color(def.color) },
      uHalo: { value: new Color(def.halo) },
      uTime: this.shared.frame.uTime,
    }, 'add', 1, DoubleSide);
    this.sun.scale.setScalar(def.size * 78);
  }

  private addPlanet(def: PlanetDef): void {
    const centre = new Vector3().fromArray(def.position);
    const ringNormal = new Vector3(0, 1, 0);
    const radii = new Vector2(0, 0);
    if (def.ring) {
      ringNormal.applyEuler(new Euler(...def.ring.tilt));
      radii.set(def.ring.inner * def.radius, def.ring.outer * def.radius);
    }
    const geometry = this.disposer.add(new SphereGeometry(1, 96, 64));
    const material = this.disposer.add(
      new ShaderMaterial({ name: 'Planet', glslVersion: GLSL3, vertexShader: worldVert, fragmentShader: planetFrag }),
    );
    material.uniforms = {
      ...this.shared.frame,
      ...this.shared.light,
      uColors: { value: def.colors.map((c) => new Color(c)) },
      uAtmosphere: { value: new Color(def.atmosphere) },
      uSeed: { value: def.seed },
      uKind: { value: def.kind === 'gas' ? 0 : 1 },
      uDepthScale: { value: BACKDROP_DEPTH },
      uRingNormal: { value: ringNormal },
      uCentre: { value: centre },
      uRingRadii: { value: radii },
    };
    const body = new Mesh(geometry, material);
    body.position.copy(centre);
    body.scale.setScalar(def.radius);
    if (def.ring) body.rotation.fromArray([...def.ring.tilt]);
    this.addMesh(body, 0);

    const shell = this.addGlow(geometry, 'Atmosphere', worldVert, atmosphereFrag, {
      uAtmosphere: { value: new Color(def.atmosphere) },
      uSunDir: this.shared.light.uSunDir,
      uCentre: { value: centre },
      uRadius: { value: def.radius },
    }, 'add', 2, BackSide);
    shell.position.copy(centre);
    shell.scale.setScalar(def.radius * 1.14);

    if (def.ring) {
      const ringGeometry = this.disposer.add(new RingGeometry(radii.x, radii.y, 160, 1));
      ringGeometry.rotateX(-Math.PI / 2);
      const ring = this.addGlow(ringGeometry, 'PlanetRing', worldVert, ringFrag, {
        uColorA: { value: new Color(def.ring.colors[0]) },
        uColorB: { value: new Color(def.ring.colors[1]) },
        uSunDir: this.shared.light.uSunDir,
        uSunColor: this.shared.light.uSunColor,
        uCentre: { value: centre },
        uRadii: { value: radii },
        uPlanetRadius: { value: def.radius },
        uSeed: { value: def.seed },
      }, 'over', 3, DoubleSide);
      ring.position.copy(centre);
      ring.rotation.fromArray([...def.ring.tilt]);
    }
  }

  private addGate(def: NonNullable<EnvironmentDef['gate']>, livery: FactionDef['livery']): void {
    const gate = new Group();
    gate.position.fromArray(def.position);
    gate.lookAt(0, 0, 0);
    gate.rotateX(def.rotation[0]);
    gate.rotateY(def.rotation[1]);
    gate.rotateZ(def.rotation[2]);
    gate.scale.setScalar(def.radius);
    const geometry = this.disposer.add(buildShatteredGate());
    const material = this.disposer.add(
      new ToonMaterial(this.shared, {
        livery,
        inkClass: 'backdrop',
        panelScale: 0.1,
        panelLine: 0.0018,
        toneAmount: 0.6,
        objectId: 27,
        depthScale: BACKDROP_DEPTH,
      }),
    );
    gate.add(new Mesh(geometry, material));
    const disc = this.disposer.add(new PlaneGeometry(2.04, 2.04));
    const membrane = this.addGlow(disc, 'GateMembrane', worldVert, membraneFrag, {
      uColorA: { value: new Color('#6dffe0') },
      uColorB: { value: new Color('#2a49e8') },
      uTime: this.shared.frame.uTime,
    }, 'over', 4, DoubleSide);
    gate.add(membrane);
    this.group.add(gate);
    this.gate = gate;
  }

  private addGlow(
    geometry: ConstructorParameters<typeof Mesh>[0],
    name: string,
    vertexShader: string,
    fragmentShader: string,
    uniforms: Record<string, IUniform>,
    blend: 'add' | 'over',
    order: number,
    side?: typeof DoubleSide | typeof BackSide,
  ): Mesh {
    const material = this.disposer.add(
      createEffectMaterial({ name, vertexShader, fragmentShader, uniforms, blend, ...(side === undefined ? {} : { side }) }),
    );
    return this.addMesh(new Mesh(geometry, material), order);
  }

  private addMesh(mesh: Mesh, order: number): Mesh {
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }
}
