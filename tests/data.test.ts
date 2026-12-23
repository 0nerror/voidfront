import { describe, expect, it } from 'vitest';
import { environments, factions, labShots, lightingPresets, parseModules, Registry, ships } from '@/data/registry';
import { shipSchema, SLOT_NAMES } from '@/data/schemas';
import { buildLivery, buildRamp } from '@/game/rendering/materials/palette';

const luma = (c: { r: number; g: number; b: number }) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;

describe('content registries', () => {
  it('loads every definition', () => {
    expect(factions.all().map((f) => f.id).sort()).toEqual(['ancient', 'kharad', 'sylari', 'terran', 'veyr']);
    expect(ships.all().length).toBeGreaterThanOrEqual(2);
    expect(environments.all().length).toBeGreaterThanOrEqual(1);
    expect(lightingPresets.all().length).toBeGreaterThanOrEqual(4);
    expect(labShots.all().length).toBeGreaterThanOrEqual(7);
  });

  it('names the file and field when a definition is broken', () => {
    const bad = { ...ships.get('tcn-halberd'), lengthMeters: -4 };
    expect(() => parseModules('ship', shipSchema, { '/data/ships/bad.json': bad })).toThrow(/bad\.json[\s\S]*lengthMeters/);
  });

  it('rejects duplicate and unknown ids', () => {
    expect(() => new Registry('thing', [{ id: 'a' }, { id: 'a' }])).toThrow(/Duplicate/);
    expect(() => factions.get('nobody')).toThrow(/Unknown faction/);
  });
});

describe('toon ramps', () => {
  it('step up in brightness for every slot of every faction', () => {
    for (const f of factions.all()) {
      for (const slot of SLOT_NAMES) {
        const r = buildRamp(f.livery.slots[slot].base, f.livery.shadowTint, f.livery.lightTint);
        const label = `${f.id}/${slot}`;
        expect(luma(r.mid), label).toBeGreaterThan(luma(r.deep));
        expect(luma(r.lit), label).toBeGreaterThan(luma(r.mid));
        expect(luma(r.high), label).toBeGreaterThan(luma(r.lit));
      }
    }
  });

  it('never let a shadow go neutral grey', () => {
    for (const f of factions.all()) {
      const { deep } = buildRamp(f.livery.slots.primary.base, f.livery.shadowTint, f.livery.lightTint);
      const max = Math.max(deep.r, deep.g, deep.b);
      const min = Math.min(deep.r, deep.g, deep.b);
      expect((max - min) / max, f.id).toBeGreaterThan(0.3);
    }
  });

  it('fill the shader arrays exactly', () => {
    const { ramp, surface } = buildLivery(factions.get('terran').livery);
    expect(ramp).toHaveLength(32);
    expect(surface).toHaveLength(8);
  });
});
