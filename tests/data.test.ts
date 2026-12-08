import { readFileSync } from 'node:fs';
import { geoArea, geoDistance } from 'd3-geo';
import { describe, expect, it } from 'vitest';
import { countryAt } from '../src/data/hitTest';
import type { Country, WorldData } from '../src/types';

// The game data is the built file, not source code: this fails until `npm run data` has run.
const world: WorldData = JSON.parse(
  readFileSync(new URL('../public/data/europe.json', import.meta.url), 'utf8'),
);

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
  const at = (lon: number, lat: number) => countryAt(world, [lon, lat]);

  it('finds the right country at known points', () => {
    expect(at(34.1, 44.95)?.code).toBe('UA'); // Crimea (UN position)
    expect(at(33.52, 44.6)?.code).toBe('UA');
    expect(at(33.37, 35.2)?.code).toBe('CY'); // Nicosia, north side of the Green Line
    expect(at(21.17, 42.66)?.code).toBe('XK');
    expect(at(12.4534, 41.9029)?.code).toBe('VA'); // microstate beats Italy
    expect(at(12.4964, 41.9028)?.code).toBe('IT');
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
