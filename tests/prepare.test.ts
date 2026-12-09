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
    expect(back.italyKeepVatican).toEqual(world.italyKeepVatican);
    expect(back.crimeaRussia).toEqual(world.crimeaRussia);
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

  it('builds every shape group with a border set and a play range for every vertex', () => {
    const prepared = prepareGeometry(world);
    const groups = [
      prepared.land,
      prepared.micro.base,
      prepared.micro.enlarged,
      prepared.micro.withoutVa,
      prepared.crimea.ukraine,
      prepared.crimea.russia,
    ];
    for (const group of groups) {
      const vertices = group.mesh.positions.length / 3;
      let covered = 0;
      for (const range of group.ranges) {
        expect(range.start).toBe(covered);
        expect(range.count).toBeGreaterThan(0);
        covered += range.count;
      }
      expect(covered).toBe(vertices);
      expect(group.mesh.play).toHaveLength(vertices);
      expect(group.borders.bands).toHaveLength(2);
    }
  });

  it('covers every country exactly once across the selected groups', () => {
    const prepared = prepareGeometry(world);
    const codes = [
      ...prepared.land.ranges,
      ...prepared.micro.enlarged.ranges,
      ...prepared.crimea.ukraine.ranges,
    ].map((r) => r.code);
    expect(codes.sort()).toEqual(world.countries.map((c) => c.code).sort());
    expect(prepared.crimea.ukraine.ranges.map((r) => r.code).sort()).toEqual(['RU', 'UA']);
    expect(prepared.crimea.russia.ranges.map((r) => r.code).sort()).toEqual(['RU', 'UA']);
    const microAll = [...MICROSTATES, 'IT'].sort();
    expect(prepared.micro.base.ranges.map((r) => r.code).sort()).toEqual(microAll);
    expect(prepared.micro.withoutVa.ranges.map((r) => r.code).sort()).toEqual(microAll);

    // VA off means the true-size Vatican mesh is in the group, not the enlarged one.
    const vaSpan = (group: typeof prepared.micro.base) => {
      const range = group.ranges.find((r) => r.code === 'VA')!;
      const at = (i: number) => [
        group.mesh.positions[(range.start + i) * 3],
        group.mesh.positions[(range.start + i) * 3 + 1],
        group.mesh.positions[(range.start + i) * 3 + 2],
      ];
      let span = 0;
      const a = at(0);
      for (let i = 1; i < range.count; i++) {
        const b = at(i);
        span = Math.max(span, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
      }
      return span;
    };
    expect(vaSpan(prepared.micro.withoutVa)).toBeCloseTo(vaSpan(prepared.micro.base), 6);
    expect(vaSpan(prepared.micro.enlarged)).toBeGreaterThan(vaSpan(prepared.micro.base) * 10);
  });

  it('rewrites play flags for a region in every group without a rebuild', () => {
    const prepared = prepareGeometry(world);
    for (const group of [prepared.land, prepared.micro.base]) {
      applyPlayable(group.mesh.play, group.ranges, REGION_SET.europe);
      for (const range of group.ranges) {
        const want = REGION_SET.europe.has(range.code) ? 1 : 0;
        expect(group.mesh.play[range.start], range.code).toBe(want);
        expect(group.mesh.play[range.start + range.count - 1], range.code).toBe(want);
      }
    }
    expect(prepared.micro.base.ranges.map((r) => r.code)).toContain('VA');
  });
});
