import { Color, Vector3 } from 'three';
import type { EffectsSystem } from '../effects/EffectsSystem';
import type { ShipVisual } from '../entities/ShipVisual';
import { Random } from '../core/random';

/** Staged fire for judging weapon and explosion art together. No hit logic: that is Phase 3. */
export class Skirmish {
  active = false;
  private readonly rng = new Random(616);
  private t = 0;
  private gun = 0;
  private nextGun = 0;
  private nextBattery = 0.4;
  private nextBlast = 0.3;
  private nextMissile = 0.2;
  private nextChain = 1.2;
  private readonly p = new Vector3();
  private readonly d = new Vector3();
  private readonly friendly: Color;
  private readonly hostile: Color;

  constructor(
    private readonly effects: EffectsSystem,
    private readonly squad: ShipVisual[],
    private readonly capital: ShipVisual,
    colors: { friendly: string; hostile: string },
  ) {
    this.friendly = new Color(colors.friendly);
    this.hostile = new Color(colors.hostile);
  }

  reset(active: boolean): void {
    this.active = active;
    this.t = 0;
    this.nextGun = 0;
    this.nextBattery = 0.2;
    this.nextBlast = 0.15;
    this.nextMissile = 0.1;
    this.nextChain = 0.6;
  }

  update(dt: number): void {
    if (!this.active) return;
    const { rng, effects } = this;
    this.t += dt;
    const lead = this.squad[0]!;
    if (this.t > this.nextGun) {
      this.nextGun = this.t + (this.gun % 24 === 23 ? 0.5 : 0.075);
      this.squad.forEach((ship, k) => {
        const guns = ship.hardpoints('gun');
        this.fire(ship, guns[(this.gun + k) % guns.length]!, this.friendly, 700, 0.12, 9);
      });
      this.gun++;
    }
    if (this.t > this.nextMissile) {
      this.nextMissile = this.t + 1.7;
      const pylon = rng.pick(lead.hardpoints('missile'));
      lead.muzzle(pylon, this.p, this.d);
      this.effects.missile(this.p.clone(), this.d.multiplyScalar(80).add(lead.velocity), rng.range(1.7, 2.3));
    }
    if (this.t > this.nextBattery) {
      this.nextBattery = this.t + 0.2;
      const battery = rng.pick(this.capital.hardpoints('turret'));
      this.capital.muzzle(battery, this.p, this.d);
      const aim = lead.root.position.clone().addScaledVector(lead.velocity, 0.8);
      aim.add(new Vector3(rng.range(-70, 70), rng.range(-34, 60), rng.range(-70, 70)));
      effects.bolt(this.p, aim.sub(this.p).normalize(), { speed: 620, color: this.hostile, radius: 0.85, length: 30, life: 2.2 });
    }
    if (this.t > this.nextBlast) {
      this.nextBlast = this.t + rng.range(0.7, 1.3);
      lead.root.updateMatrixWorld();
      const at = new Vector3(rng.sign() * rng.range(12, 60), rng.range(-14, 26), rng.range(-170, -70)).applyMatrix4(lead.root.matrixWorld);
      effects.explosion(at, rng.range(5, 11));
    }
    if (this.t > this.nextChain) {
      this.nextChain = this.t + 6;
      this.capital.root.updateMatrixWorld();
      const m = this.capital.root.matrixWorld;
      effects.chainExplosion(new Vector3(90, 30, -160).applyMatrix4(m), new Vector3(110, 40, 90).applyMatrix4(m), 26, 7, 2.2);
    }
  }

  private fire(ship: ShipVisual, gun: Parameters<ShipVisual['muzzle']>[0], color: Color, speed: number, radius: number, length: number): void {
    ship.muzzle(gun, this.p, this.d);
    this.effects.bolt(this.p, this.d, { speed, color, radius, length, life: 1.1, inherit: ship.velocity });
  }
}
