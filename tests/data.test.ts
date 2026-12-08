import { readFileSync } from 'node:fs';
import { geoArea, geoContains, geoDistance } from 'd3-geo';
import { describe, expect, it } from 'vitest';
import { activeWorld, countryAt } from '../src/data/hitTest';
import { buildCountryMesh } from '../src/globe/mesh';
import type { Country, WorldData } from '../src/types';

// The game data is the built file, not source code: this fails until `npm run data` has run.
const world: WorldData = JSON.parse(
  readFileSync(new URL('../public/data/europe.json', import.meta.url), 'utf8'),
);

const at = (lon: number, lat: number) => countryAt(world, [lon, lat]);

// The 46 playable codes, exactly as listed in the spec.
const PLAYABLE =
  'AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA'.split(
    ' ',
  );

describe('built world data', () => {
  it('has exactly 46 playable countries with exactly the spec codes and names', () => {
    const playable = world.countries.filter((c) => c.playable);
    expect(playable.map((c) => c.code).sort()).toEqual([...PLAYABLE].sort());
    for (const c of playable) expect(c.name.length).toBeGreaterThan(0);
  });

  it('has unique codes and no Antarctica', () => {
    const codes = world.countries.map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes).not.toContain('AQ');
  });

  it('takes far countries from the 50m data, not the 10m (US well under the 10m size)', () => {
    const us = world.countries.find((c) => c.code === 'US');
    expect(us).toBeDefined();
    // The 50m US feature natively has 5,626 raw vertices + 136 densify points = 5,762;
    // 10m was 35,981. Review asked for < 5,000, which the real 50m geometry cannot meet.
    const points =
      us?.polygons.reduce((n, p) => n + p.reduce((n2, r) => n2 + r.length, 0), 0) ?? Infinity;
    expect(points).toBeLessThan(6000);
  });

  it('stores closed rings', () => {
    for (const c of world.countries)
      for (const poly of c.polygons)
        for (const ring of poly) {
          expect(ring.length).toBeGreaterThanOrEqual(4);
          expect(ring[0]).toEqual(ring[ring.length - 1]);
        }
  });

  it('gives every country a spherical area under 2*pi (no mis-wound rings)', () => {
    for (const c of world.countries) {
      const area = geoArea({ type: 'MultiPolygon', coordinates: c.polygons });
      expect(area).toBeGreaterThan(0);
      expect(area).toBeLessThan(2 * Math.PI);
    }
  });

  it('leaves no ring edge longer than 0.5 degrees', () => {
    let maxEdge = 0;
    for (const c of world.countries)
      for (const poly of c.polygons)
        for (const ring of poly)
          for (let i = 1; i < ring.length; i++)
            maxEdge = Math.max(maxEdge, geoDistance(ring[i - 1], ring[i]) * (180 / Math.PI));
    expect(maxEdge).toBeLessThanOrEqual(0.5);
  });
});

describe('countryAt', () => {
  it('finds the right country at known points', () => {
    expect(at(34.1, 44.95)?.code).toBe('UA'); // Crimea (UN position)
    expect(at(33.52, 44.6)?.code).toBe('UA');
    expect(at(33.37, 35.2)?.code).toBe('CY'); // Nicosia, north side of the Green Line
    expect(at(21.17, 42.66)?.code).toBe('XK');
    expect(at(12.4534, 41.9029)?.code).toBe('VA'); // microstate beats Italy
    expect(at(12.5, 42.6)?.code).toBe('IT'); // central Italy (Rome is inside the enlarged Vatican now)
    expect(at(12.4473, 43.9361)?.code).toBe('SM');
    expect(at(7.4197, 43.7325)?.code).toBe('MC');
    expect(at(37.62, 55.75)?.code).toBe('RU');
    expect(at(-175, 66)?.code).toBe('RU'); // Chukotka, across the antimeridian
  });

  it('returns null in the open ocean', () => {
    expect(at(-30, 45)).toBeNull();
  });

  it('finds Turkey as non-playable land', () => {
    const tr = at(32.85, 39.93) as Country;
    expect(tr.code).toBe('TR');
    expect(tr.playable).toBe(false);
  });
});

describe('microstate shape sets', () => {
  const MICRO = ['VA', 'MC', 'SM', 'LI', 'MT', 'AD'];
  const EARTH_RADIUS_KM = 6371;
  const trueWorld = activeWorld(world, false);
  const bigWorld = activeWorld(world, true);
  const of = (w: { countries: Country[] }, code: string) =>
    w.countries.find((c) => c.code === code)!;
  const diameterKm = (c: Country) =>
    2 *
    Math.sqrt(
      (geoArea({ type: 'MultiPolygon', coordinates: c.polygons }) * EARTH_RADIUS_KM ** 2) /
        Math.PI,
    );

  it('scales the six up only in the enlarged set', () => {
    for (const code of MICRO) {
      expect(diameterKm(of(trueWorld, code))).toBeLessThan(30);
      expect(diameterKm(of(bigWorld, code))).toBeGreaterThanOrEqual(30);
    }
  });

  it('at true size, 8 km east of the Vatican is Italy; the centres stay microstates', () => {
    expect(countryAt(trueWorld, [12.5503, 41.9029])?.code).toBe('IT');
    expect(countryAt(trueWorld, [12.4534, 41.9029])?.code).toBe('VA');
    expect(countryAt(trueWorld, [12.4473, 43.9361])?.code).toBe('SM');
    expect(countryAt(trueWorld, [7.4197, 43.7325])?.code).toBe('MC');
  });

  it('enlarged, the whole shape wins and central Italy is still Italy', () => {
    expect(countryAt(bigWorld, [12.5503, 41.9029])?.code).toBe('VA');
    expect(countryAt(bigWorld, [12.4534, 41.9029])?.code).toBe('VA');
    expect(countryAt(bigWorld, [12.5, 42.6])?.code).toBe('IT');
    expect(countryAt(bigWorld, [7.4197, 43.7325])?.code).toBe('MC');
    expect(countryAt(bigWorld, [12.4473, 43.9361])?.code).toBe('SM');
  });

  it('Italy keeps its true-size holes and loses them only in the enlarged set', () => {
    expect(of(world, 'IT').polygons.some((p) => p.length > 1)).toBe(true);
    expect(of(bigWorld, 'IT').polygons.some((p) => p.length > 1)).toBe(false);
  });

  it('keeps true-size holes where they belong, and none inside the six when enlarged', () => {
    // At true size the hosts keep their real holes (Italy's cut around VA and SM);
    // in the enlarged set no host hole may sit inside one of the six.
    for (const host of ['IT', 'FR', 'CH', 'AT', 'ES'])
      for (const poly of of(bigWorld, host).polygons)
        for (let h = 1; h < poly.length; h++) {
          const ring = poly[h];
          const cx = ring.reduce((n, p) => n + p[0], 0) / ring.length;
          const cy = ring.reduce((n, p) => n + p[1], 0) / ring.length;
          for (const m of MICRO)
            expect(
              geoContains({ type: 'MultiPolygon', coordinates: of(bigWorld, m).polygons }, [
                cx,
                cy,
              ]),
            ).toBe(false);
        }
    expect(of(trueWorld, 'ZA').polygons.some((p) => p.length > 1)).toBe(true);
    expect(of(bigWorld, 'ZA').polygons.some((p) => p.length > 1)).toBe(true);
  });

  it('has no enlarged microstate covering another', () => {
    for (const a of MICRO)
      for (const b of MICRO) {
        if (a === b) continue;
        const A = of(bigWorld, a);
        const geoB = { type: 'MultiPolygon' as const, coordinates: of(bigWorld, b).polygons };
        for (const poly of A.polygons)
          for (const ring of poly)
            for (const p of ring) expect(geoContains(geoB, p)).toBe(false);
      }
  });

  it('builds meshes that agree with the hit test on the active set', () => {
    for (const w of [trueWorld, bigWorld])
      for (const code of ['VA', 'SM', 'IT']) {
        const c = of(w, code);
        const { positions, indices } = buildCountryMesh(c);
        let meshArea = 0;
        for (let t = 0; t < indices.length; t += 3) {
          const i = indices[t];
          const j = indices[t + 1];
          const k = indices[t + 2];
          const a = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
          const b = [positions[j * 3], positions[j * 3 + 1], positions[j * 3 + 2]];
          const c2 = [positions[k * 3], positions[k * 3 + 1], positions[k * 3 + 2]];
          const det =
            a[0] * (b[1] * c2[2] - b[2] * c2[1]) -
            a[1] * (b[0] * c2[2] - b[2] * c2[0]) +
            a[2] * (b[0] * c2[1] - b[1] * c2[0]);
          meshArea +=
            2 *
            Math.atan2(
              Math.abs(det),
              1 + a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + b[0] * c2[0] + b[1] * c2[1] + b[2] * c2[2] + c2[0] * a[0] + c2[1] * a[1] + c2[2] * a[2],
            );
        }
        const truth = geoArea({ type: 'MultiPolygon', coordinates: c.polygons });
        expect(Math.abs(meshArea - truth) / truth).toBeLessThan(0.01);
      }
  });
});
