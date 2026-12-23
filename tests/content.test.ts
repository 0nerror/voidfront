import { describe, expect, it } from 'vitest';
import { campaigns, missions } from '@/data/registry';
import { MISSION_TYPES } from '@/data/story';
import { validateContent } from '@/data/validate';

describe('content', () => {
  it('refers only to things that exist, and asks only for flags that can be earned', () => {
    expect(validateContent()).toEqual([]);
  });
  it('covers every type of mission', () => {
    expect(new Set(missions.all().map((m) => m.type))).toEqual(new Set(MISSION_TYPES));
  });
  it('gives every campaign six missions and at least five people', () => {
    for (const c of campaigns.all()) {
      expect(c.missions).toHaveLength(6);
      expect(new Set(c.squad).size).toBeGreaterThanOrEqual(5);
    }
  });
});
