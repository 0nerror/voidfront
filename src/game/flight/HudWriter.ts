import { Quaternion, Vector3, type PerspectiveCamera } from 'three';
import type { SimEvent } from '../combat/events';
import type { Craft } from '../combat/Craft';
import { angleOff, leadPoint } from '../combat/targeting';
import { clamp, damp } from '../core/math';
import type { InputManager } from '../input/InputManager';
import type { SectorScene } from '../sector/SectorScene';
import { createHudFrame, MAX_BRACKETS, MAX_CONTACTS, MAX_FRIENDS, MAX_GOALS, projectMark, type ContactKind } from './HudFrame';

const FAR = 900;
const NEAR = 120;
/** Unmanned friends are only named when this close. */
const LABEL_RANGE = 2600;

/** Reads a scene and fills in the HUD frame. The only place that knows both. */
export class HudWriter {
  readonly frame = createHudFrame();
  /** Range at which the crosshair is drawn. Follows the target so the sights agree with the guns. */
  private range = FAR;
  private readonly v = new Vector3();
  private readonly lead = new Vector3();
  private readonly inverse = new Quaternion();

  note(event: SimEvent, scene: SectorScene): void {
    const { player } = scene.sim;
    if (event.type === 'hit' && event.by === player) this.frame.hits++;
    else if (event.type === 'destroyed' && event.craft !== player && event.by === player) this.frame.kills++;
    if ((event.type === 'hit' || event.type === 'impact') && event.craft === player) this.frame.wounds++;
  }

  write(scene: SectorScene, input: InputManager, camera: PerspectiveCamera, dt: number, ahead: number): void {
    const { frame: hud, v } = this;
    const { sim } = scene;
    const { player } = sim;
    const { flight, arms, controls } = player;
    const { position } = scene.player;
    const target = player.target?.alive ? player.target : null;

    hud.speed = flight.speed;
    hud.throttle = controls.throttle;
    hud.boost = flight.boostCharge;
    hud.boosting = flight.boosting;
    hud.gliding = controls.glide;
    hud.shield = player.shield / player.def.durability.shield;
    hud.hull = player.hull / player.def.durability.hull;
    hud.alive = player.alive;
    hud.outOfBounds = sim.outOfBounds;
    hud.stick.x = input.stick.x;
    hud.stick.y = input.stick.y;
    hud.stick.shown = input.showsStick;
    hud.adrift = input.adrift && player.alive;

    this.range = damp(this.range, target ? clamp(target.flight.position.distanceTo(position), NEAR, FAR) : FAR, 8, dt);
    projectMark(flight.getForward(v).multiplyScalar(this.range).add(position), camera, hud.nose);
    projectMark(v.copy(flight.velocity).setLength(FAR).add(position), camera, hud.drift);

    this.inverse.copy(scene.player.attitude).invert();
    hud.disrupted = player.disrupted > 0;
    hud.blips = hud.brackets = hud.allies = 0;
    hud.target.shown = hud.lead.shown = target !== null;
    hud.target.lock = 0;
    for (const visual of scene.others) {
      const { craft } = visual;
      if (!craft.alive) continue;
      if (craft.team !== 'hostile') {
        this.friend(craft, visual.position, position, camera);
        continue;
      }
      if (craft !== target && !sim.detects(craft)) continue;
      this.blip(visual.position, position, craft === target ? 'target' : 'hostile');
      if (craft !== target) {
        if (hud.brackets < MAX_BRACKETS) projectMark(visual.position, camera, hud.others[hud.brackets++]!);
        continue;
      }
      const t = hud.target;
      const part = player.targetPart;
      this.lead.copy(visual.position);
      if (part) craft.locate(part, this.lead).sub(craft.flight.position).add(visual.position);
      projectMark(this.lead, camera, t.mark);
      t.distance = Math.max(0, this.lead.distanceTo(position) - (part || !craft.large ? 0 : craft.reach * 0.5));
      t.shield = craft.shield / craft.def.durability.shield;
      t.hull = part ? part.hull / part.max : craft.hull / craft.def.durability.hull;
      t.name = part ? part.name : craft.name;
      t.lock = arms.lock;
      const gun = arms.gun;
      hud.lead.shown = gun !== null && t.distance < gun.range * 1.25;
      if (gun) {
        leadPoint(player, craft, gun.speed, this.lead);
        hud.lead.hot = t.distance < gun.range && angleOff(player, this.lead) < (gun.gimbalDeg * arms.def.tuning.gimbal * Math.PI) / 180;
        this.lead.sub(craft.flight.position).add(visual.position);
        projectMark(this.lead, camera, hud.lead.mark);
      }
    }
    hud.missiles.incoming = player.threats.length;
    hud.missiles.nearest = Infinity;
    for (const m of player.threats) {
      this.blip(m.position, position, 'missile');
      hud.missiles.nearest = Math.min(hud.missiles.nearest, m.position.distanceTo(position));
    }

    hud.arms.energy = arms.energy / arms.def.capacitor;
    const missile = arms.missile;
    hud.arms.name = missile?.weapon.name ?? '';
    hud.arms.ammo = missile?.ammo ?? 0;
    hud.arms.seeking = missile?.weapon.guidance === 'seeking';
    hud.arms.decoys = arms.decoys;

    const { course, encounter, mission } = sim;
    const place = mission?.waypoint() ?? null;
    hud.waypoint = place !== null;
    if (place) {
      projectMark(place, camera, hud.gate);
      hud.gateDistance = place.distanceTo(position);
      this.blip(place, position, 'gate');
    }
    hud.mission = mission !== null;
    hud.goals = 0;
    for (const o of mission?.objectives.list ?? []) {
      if (o.state === 'hidden' || hud.goals >= MAX_GOALS) continue;
      const line = hud.objectives[hud.goals++]!;
      line.text = o.def.text;
      line.detail = o.state === 'active' ? o.detail : '';
      line.state = o.state;
      line.optional = o.def.optional;
    }
    hud.course.shown = course !== null;
    if (course) {
      const gate = sim.gates[course.next]!;
      projectMark(gate.position, camera, hud.gate);
      hud.gateDistance = gate.position.distanceTo(position);
      this.blip(gate.position, position, 'gate');
      hud.course.state = course.state;
      hud.course.elapsed = course.elapsed + (course.state === 'running' ? ahead : 0);
      hud.course.next = course.next;
      hud.course.total = sim.gates.length;
      hud.course.delta = course.delta;
    }
    hud.fight.shown = encounter !== null;
    if (encounter) {
      hud.fight.wave = encounter.wave + 1;
      hud.fight.waves = encounter.def.waves.length;
      hud.fight.left = encounter.remaining;
      hud.fight.time = encounter.time;
      hud.fight.kills = encounter.kills;
      hud.fight.total = encounter.total;
    }
  }

  private friend(craft: Craft, at: Vector3, from: Vector3, camera: PerspectiveCamera): void {
    const { frame: hud } = this;
    if (hud.allies < MAX_FRIENDS && (craft.pilot !== null || at.distanceTo(from) < LABEL_RANGE)) {
      const f = hud.friends[hud.allies++]!;
      projectMark(at, camera, f.mark);
      f.name = craft.name;
    }
    this.blip(at, from, 'friend');
  }

  private blip(at: Vector3, from: Vector3, kind: ContactKind): void {
    const { frame: hud, v } = this;
    if (hud.blips >= MAX_CONTACTS) return;
    v.copy(at).sub(from).applyQuaternion(this.inverse).normalize();
    const out = Math.acos(clamp(-v.z, -1, 1)) / Math.PI;
    const flat = Math.hypot(v.x, v.y) || 1;
    const contact = hud.contacts[hud.blips++]!;
    contact.x = (v.x / flat) * out;
    contact.y = (v.y / flat) * out;
    contact.kind = kind;
  }
}
