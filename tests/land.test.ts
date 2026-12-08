import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { regionWorld } from '../src/data/hitTest';
import { REGION_SET } from '../src/regions';
import { chunkBorders } from '../src/globe/borders';
import { landGroups } from '../src/globe/land';
import { lonLatToVec, simplifyRing } from '../src/globe/mesh';
import type { Ring, WorldData } from '../src/types';

const world: WorldData = JSON.parse(
  readFileSync(new URL('../public/data/world.json', import.meta.url), 'utf8'),
);

const PLAYABLE =
  'AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA'.split(
    ' ',
  );

describe('landGroups', () => {
  // The grey overlay and the coloured land must be a partition of the active world,
  // in both microstate modes, or a country is either double-drawn or invisible.
  for (const enlarged of [true, false]) {
    it(`splits Europe's playable from grey with microstates ${enlarged ? 'enlarged' : 'true size'}`, () => {
      const active = regionWorld(world, REGION_SET.europe, enlarged);
      const { playable, grey } = landGroups(active.countries);
      expect(playable.map((c) => c.code).sort()).toEqual([...PLAYABLE].sort());
      const greyCodes = new Set(grey.map((c) => c.code));
      for (const c of active.countries) expect(greyCodes.has(c.code)).toBe(!c.playable);
      expect(greyCodes.has('TR')).toBe(true); // in Europe's neighbourhood but not playable
      expect(greyCodes.has('GL')).toBe(true); // far-away grey land
      expect(greyCodes.has('FR')).toBe(false); // playable stays coloured ...
      expect(greyCodes.has('MA')).toBe(true); // Africa is grey in a Europe run
    });
  }

  it('colours all 197 world countries in a World run', () => {
    const { playable, grey } = landGroups(regionWorld(world, REGION_SET.world, true).countries);
    expect(playable).toHaveLength(197);
    expect(grey.some((c) => c.code === 'TR')).toBe(false);
    expect(grey.some((c) => c.code === 'GL')).toBe(true); // still not a country with a flag
  });

  it('keeps a playable country whole, overseas parts included', () => {
    const { playable } = landGroups(regionWorld(world, REGION_SET.europe, true).countries);
    const fr = playable.find((c) => c.code === 'FR')!;
    // French Guiana is part of France, not a separate grey feature.
    expect(
      fr.polygons.some((poly) =>
        poly[0].some(([lon, lat]) => lon < -50 && lat > 0 && lat < 10),
      ),
    ).toBe(true);
  });
});

describe('simplifyRing', () => {
  it('drops points within tolerance of the chord and stays closed', () => {
    const ring: Ring = [
      [0, 0],
      [1, 0],
      [2, 0],
      [2, 1],
      [0, 1],
      [0, 0],
    ];
    const out = simplifyRing(ring, 0.01);
    expect(out).toEqual([
      [0, 0],
      [2, 0],
      [2, 1],
      [0, 1],
      [0, 0],
    ]);
    expect(out[0]).toEqual(out[out.length - 1]);
  });

  it('never collapses a ring into a line, however coarse the tolerance', () => {
    const tiny: Ring = [
      [0, 0],
      [0.1, 0],
      [0.1, 0.1],
      [0, 0.1],
      [0, 0],
    ];
    const out = simplifyRing(tiny, 10);
    expect(out.length).toBe(tiny.length);
    expect(out[0]).toEqual(out[out.length - 1]);
  });

  it('keeps detail that is larger than the tolerance', () => {
    const ring: Ring = [
      [0, 0],
      [1, 0],
      [2, 0],
      [1, 1],
      [0, 0],
    ];
    const out = simplifyRing(ring, 0.5);
    expect(out).toContainEqual([1, 1]); // the peak is 1 degree off the chord
  });
});

describe('chunkBorders', () => {
  it('groups segments by their 10 degree cell without losing any', () => {
    const seg = (a: [number, number], b: [number, number]): number[] => [
      ...lonLatToVec(a),
      ...lonLatToVec(b),
    ];
    const segments = new Float32Array([
      ...seg([0, 0], [0.1, 0.1]),
      ...seg([1, 1], [1.1, 1.1]), // same 10 degree cell
      ...seg([40, 40], [40.1, 40.1]),
    ]);
    const chunks = chunkBorders(segments, 10);
    expect(chunks.size).toBe(2);
    let total = 0;
    for (const chunk of chunks.values()) {
      expect(chunk.length % 6).toBe(0);
      total += chunk.length;
    }
    expect(total).toBe(segments.length);
    expect(Math.max(...[...chunks.values()].map((c) => c.length))).toBe(12);
  });
});
