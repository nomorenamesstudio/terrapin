import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { countryAt } from '../src/data/hitTest';
import { expandWorld } from '../src/data/expand';
import { applyPlayable, compactWorld, prepareGeometry } from '../src/globe/prepare';
import { REGION_SET } from '../src/regions';
import { MICROSTATES } from '../src/types';
import type { LonLat, WorldData } from '../src/types';

const world: WorldData = JSON.parse(
  readFileSync(new URL('../public/data/world.json', import.meta.url), 'utf8'),
);

describe('worker world preparation', () => {
  it('round-trips every country and point through the compact transfer form', async () => {
    const back = await expandWorld(compactWorld(world));
    expect(back.countries).toEqual(world.countries);
    expect(back.enlargedMicrostates).toEqual(world.enlargedMicrostates);
  });

  it('judges the same spots after the round trip', async () => {
    const back = await expandWorld(compactWorld(world));
    const points: LonLat[] = [
      [14.8, 46.1],
      [-30, 45],
      [12.4534, 41.9029],
      [24.9, 60.2],
      [2.35, 48.85],
    ];
    for (const p of points) {
      expect(countryAt(back, p)?.code ?? null).toBe(countryAt(world, p)?.code ?? null);
    }
  });

  it('builds both microstate shape sets from shared country meshes', () => {
    const prepared = prepareGeometry(world);
    expect(prepared.base.land.positions.length).toBeGreaterThan(0);
    expect(prepared.base.borders.bands).toHaveLength(2);
    expect(prepared.variant).not.toBeNull();
    expect(prepared.variant!.land.positions.length).toBeGreaterThan(0);
  });

  it('records a play range for every vertex so a region can be switched without a rebuild', () => {
    const prepared = prepareGeometry(world);
    for (const set of [prepared.base, prepared.variant!]) {
      const vertices = set.land.positions.length / 3;
      let covered = 0;
      for (const range of set.landRanges) {
        expect(range.start).toBe(covered);
        expect(range.count).toBeGreaterThan(0);
        covered += range.count;
      }
      expect(covered).toBe(vertices);
      expect(set.land.play).toHaveLength(vertices);
      expect(set.microRanges.map((r) => r.code).sort()).toEqual([...MICROSTATES].sort());
    }

    const set = prepared.base;
    for (const [ranges, play] of [
      [set.landRanges, set.land.play],
      [set.microRanges, set.micro.play],
    ] as const) {
      applyPlayable(play, ranges, REGION_SET.europe);
      for (const range of ranges) {
        const want = REGION_SET.europe.has(range.code) ? 1 : 0;
        expect(play[range.start], range.code).toBe(want);
        expect(play[range.start + range.count - 1], range.code).toBe(want);
      }
    }
  });
});
