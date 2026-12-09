import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { maxRevealAngle, paintReveal, revealAlpha, revealRadius } from '../src/zen/paint';
import { createZenMaterials } from '../src/zen/cork';
import type { Country, LonLat, WorldData } from '../src/types';
import { geoContains, geoDistance } from 'd3-geo';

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

// Samples on the rings and on a grid inside the polygon. Boundary and interior
// points both matter: a painted country must be opaque up to its border.
function sampleCountry(country: Country, stepDeg: number): LonLat[] {
  const points: LonLat[] = [];
  let minX = 180;
  let minY = 90;
  let maxX = -180;
  let maxY = -90;
  for (const poly of country.polygons)
    for (const ring of poly)
      for (const [x, y] of ring) {
        points.push([x, y]);
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
  const shape = { type: 'MultiPolygon' as const, coordinates: country.polygons };
  for (let y = minY + stepDeg / 2; y < maxY; y += stepDeg)
    for (let x = minX + stepDeg / 2; x < maxX; x += stepDeg)
      if (geoContains(shape, [x, y])) points.push([x, y]);
  return points;
}

describe('paint coverage', () => {
  const cases: [string, LonLat][] = [
    ['IT', [12.5, 42.5]],
    ['JP', [138, 36]],
    ['CL', [-70, -30]],
    ['NP', [84, 28]],
  ];

  it('is fully opaque at every point inside high-relief countries at finish', () => {
    for (const [code, pin] of cases) {
      const country = world.countries.find((c) => c.code === code)!;
      const reveal = paintReveal(country, pin);
      const samples = sampleCountry(country, 0.5);
      expect(samples.length).toBeGreaterThan(80);
      for (const p of samples) {
        const angle = geoDistance(pin, p);
        // Worst case: the fbm edge could bite inward by half the noise amplitude.
        expect(revealAlpha(angle, reveal.maxAngle, reveal, -0.5)).toBeGreaterThan(0.999);
      }
    }
  });

  it('paints through the terrain material, so relief can never occlude it', () => {
    const texture = () => new THREE.Texture();
    const materials = createZenMaterials(
      texture(),
      texture(),
      texture(),
      texture(),
      512,
      texture(),
      texture(),
      texture(),
    );
    // The paint is a lookup on the terrain fragment: there is no separate surface
    // that coarse triangles could sink below a mountain.
    expect(materials.cork.uniforms.uIdMap).toBeDefined();
    expect(materials.cork.uniforms.uPaintState).toBeDefined();
    expect('paint' in materials).toBe(false);
  });
});
