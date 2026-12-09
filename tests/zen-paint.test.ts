import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { maxRevealAngle, revealRadius } from '../src/zen/paint';
import type { Country, LonLat, WorldData } from '../src/types';

const world: WorldData = JSON.parse(
  readFileSync(new URL('../public/data/world.json', import.meta.url), 'utf8'),
);

describe('paint reveal timing', () => {
  it('starts at nothing, ends at the full country, and only grows', () => {
    const max = 0.7;
    expect(revealRadius(0, max)).toBe(0);
    expect(revealRadius(1800, max)).toBeCloseTo(max, 6);
    expect(revealRadius(5000, max)).toBeCloseTo(max, 6);
    let previous = -1;
    for (let t = 0; t <= 1800; t += 30) {
      const r = revealRadius(t, max);
      expect(r).toBeGreaterThanOrEqual(previous);
      previous = r;
    }
  });

  it('reaches the whole country in 1.8 s whatever its size', () => {
    for (const size of [0.00001, 0.01, 0.2, 1.5]) {
      expect(revealRadius(1800, size)).toBeCloseTo(size, 10);
      expect(revealRadius(1799, size)).toBeLessThan(size);
    }
  });
});

describe('maxRevealAngle', () => {
  it('is the great-circle distance to the farthest polygon vertex', () => {
    const tiny: Country = {
      code: 'T',
      name: 'Tiny',
      playable: true,
      polygons: [
        [
          [
            [1, 0],
            [1, 1],
            [0, 1],
            [0, 0],
            [1, 0],
          ],
        ],
      ],
    };
    const angle = maxRevealAngle(tiny, [0, 0]);
    expect(angle).toBeGreaterThan((1 * Math.PI) / 180);
    expect(angle).toBeLessThan((2 * Math.PI) / 180);
  });

  it('handles a country across the antimeridian without a 360 degree blow-up', () => {
    const fiji = world.countries.find((c) => c.code === 'FJ')!;
    const angle = maxRevealAngle(fiji, [178, -17.8]);
    expect(angle).toBeLessThan((30 * Math.PI) / 180);
  });

  it('covers a large country from a pin on one edge', () => {
    const russia = world.countries.find((c) => c.code === 'RU')!;
    const pin: LonLat = [30, 60];
    const angle = maxRevealAngle(russia, pin);
    // Russia spans the antimeridian; allow a wide but finite angle.
    expect(angle).toBeGreaterThan((40 * Math.PI) / 180);
    expect(angle).toBeLessThan(Math.PI);
  });
});
