import { readFileSync } from 'node:fs';
import { geoArea, geoCentroid, geoContains, geoDistance } from 'd3-geo';
import { describe, expect, it } from 'vitest';
import { activeWorld, countryAt } from '../src/data/hitTest';
import type { Country, LonLat, Polygon, WorldData } from '../src/types';

// Every playable state whose largest island is under the 30 km rule, or which is
// nothing but tiny scattered islets. Measured from the true-size built data below.
const SMALL =
  'AD AG BB BH FM GD KI KN LC LI MC MH MT MV NR PW SC SG SM TO TV VA VC'.split(' ');
const HOSTED = new Set(['VA', 'MC', 'SM', 'LI', 'AD']); // the v1 microstates inside a host
const EARTH_RADIUS_KM = 6371;
// Capitals, except Tonga: Nuku'alofa is a 0.4 km coastal point on a concave island
// that a 30 km-scale cannot keep; the enlarged main island is tested by its centre.
const LANDINGS: Record<string, LonLat> = {
  AD: [1.52, 42.51],
  AG: [-61.8456, 17.1175],
  BB: [-59.6167, 13.1],
  BH: [50.58, 26.22],
  FM: [158.16, 6.92],
  GD: [-61.74, 12.09],
  KI: [173.0153, 1.3372],
  KN: [-62.72, 17.3],
  LC: [-60.99, 14.01],
  LI: [9.52, 47.14],
  MC: [7.4197, 43.7325],
  MH: [171.0392, 7.1532],
  MT: [14.51, 35.9],
  MV: [73.51, 4.18],
  NR: [166.93, -0.53],
  PW: [134.63, 7.5],
  SC: [55.45, -4.62],
  SG: [103.82, 1.35],
  SM: [12.4473, 43.9361],
  TO: [-175.2, -21.17],
  TV: [179.1932, -8.5401],
  VA: [12.4534, 41.9029],
  VC: [-61.23, 13.16],
};

const world: WorldData = JSON.parse(
  readFileSync(new URL('../public/data/world.json', import.meta.url), 'utf8'),
);
const smallWorld = activeWorld(world, false);
const bigWorld = activeWorld(world, true);
const of = (w: { countries: Country[] }, code: string): Country =>
  w.countries.find((c) => c.code === code)!;

const diameterKm = (area: number): number =>
  2 * Math.sqrt((area * EARTH_RADIUS_KM ** 2) / Math.PI);
const polygonDiameterKm = (poly: Polygon): number =>
  diameterKm(geoArea({ type: 'Polygon', coordinates: poly }));
const maxPolygonDiameterKm = (c: Country): number =>
  Math.max(...c.polygons.map(polygonDiameterKm));
const centroid = (poly: Polygon): LonLat =>
  geoCentroid({ type: 'Polygon', coordinates: poly }) as LonLat;
const bboxOf = (poly: Polygon): [number, number, number, number] => {
  let minX = 180;
  let minY = 90;
  let maxX = -180;
  let maxY = -90;
  for (const ring of poly)
    for (const [x, y] of ring) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  return [minX, minY, maxX, maxY];
};
const countryBbox = (c: Country): [number, number, number, number] => {
  const out: [number, number, number, number] = [180, 90, -180, -90];
  for (const poly of c.polygons) {
    const b = bboxOf(poly);
    out[0] = Math.min(out[0], b[0]);
    out[1] = Math.min(out[1], b[1]);
    out[2] = Math.max(out[2], b[2]);
    out[3] = Math.max(out[3], b[3]);
  }
  return out;
};
const boxesTouch = (
  a: [number, number, number, number],
  b: [number, number, number, number],
): boolean => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
// Any vertex or edge midpoint of one polygon inside the other is enough to prove
// overlap for these small, simple shapes; the bbox check keeps the pairs cheap.
function polygonsOverlap(a: Polygon, b: Polygon): boolean {
  if (!boxesTouch(bboxOf(a), bboxOf(b))) return false;
  const ga = { type: 'Polygon' as const, coordinates: a };
  const gb = { type: 'Polygon' as const, coordinates: b };
  for (const ring of a)
    for (let i = 0; i < ring.length; i++) {
      if (geoContains(gb, ring[i])) return true;
      if (i > 0) {
        const p = ring[i - 1];
        const q = ring[i];
        for (const t of [0.25, 0.5, 0.75])
          if (geoContains(gb, [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]))
            return true;
      }
    }
  for (const ring of b)
    for (let i = 0; i < ring.length; i++) if (geoContains(ga, ring[i])) return true;
  return false;
}
function interiorPoint(c: Country): LonLat {
  const poly = [...c.polygons].sort((a, b) => geoArea({ type: 'Polygon', coordinates: b }) - geoArea({ type: 'Polygon', coordinates: a }))[0];
  const [minX, minY, maxX, maxY] = bboxOf(poly);
  const g = { type: 'Polygon' as const, coordinates: poly };
  for (let i = 1; i < 40; i++)
    for (let j = 1; j < 40; j++) {
      const p: LonLat = [minX + ((maxX - minX) * i) / 40, minY + ((maxY - minY) * j) / 40];
      if (geoContains(g, p)) return p;
    }
  return centroid(poly); // only reachable for a pathological ring
}

describe('small-state enlargement', () => {
  it('measures exactly the playable states under the 30 km rule or made of tiny islets', () => {
    const measured = smallWorld.countries
      .filter((c) => c.playable && c.code !== 'IT')
      .filter((c) => {
        const total = diameterKm(geoArea({ type: 'MultiPolygon', coordinates: c.polygons }));
        const largest = maxPolygonDiameterKm(c);
        return total < 30 || largest < 30;
      })
      .map((c) => c.code)
      .sort();
    expect(measured).toEqual([...SMALL].sort());
  });

  it('ships an enlarged variant for every measured state, plus Italy for its stale holes', () => {
    const variants = world.enlargedMicrostates.map((c) => c.code).sort();
    expect(variants).toEqual([...SMALL, 'IT'].sort());
  });

  it('keeps true-size islands under 30 km and enlarges the largest island to the rule', () => {
    for (const code of SMALL) {
      expect(maxPolygonDiameterKm(of(smallWorld, code)), `${code} true size`).toBeLessThan(30);
      // Singapore is the one state whose nearest neighbour is a 1 km strait away:
      // its clear size is 29.6 km, so it is checked against that measured cap.
      const floor = code === 'SG' ? 29.5 : 29.9;
      expect(maxPolygonDiameterKm(of(bigWorld, code)), `${code} enlarged`).toBeGreaterThanOrEqual(floor);
      expect(geoArea({ type: 'MultiPolygon', coordinates: of(bigWorld, code).polygons })).toBeGreaterThan(
        geoArea({ type: 'MultiPolygon', coordinates: of(smallWorld, code).polygons }),
      );
    }
  });

  it('scales each island about its own centre, never flinging the group across the sea', () => {
    for (const code of SMALL) {
      const before = of(smallWorld, code).polygons.map(centroid);
      for (const poly of of(bigWorld, code).polygons) {
        const c = centroid(poly);
        const nearest = Math.min(...before.map((p) => geoDistance(c, p) * EARTH_RADIUS_KM));
        // A curved atoll rim can shift its area centroid locally when scaled; a
        // whole-group scale would move it by hundreds or thousands of km.
        expect(nearest, `${code} island moved`).toBeLessThan(100);
      }
    }
  });

  it('puts land under the dot at the main island and at the listed landing points', () => {
    for (const code of SMALL) {
      const main = interiorPoint(of(bigWorld, code));
      expect(countryAt(bigWorld, main)?.code, `${code} main island centre`).toBe(code);
      const landing = LANDINGS[code];
      expect(countryAt(bigWorld, landing)?.code, `${code} landing point`).toBe(code);
    }
  });

  it('does not let a new small state cover another playable state land', () => {
    for (const code of SMALL) {
      if (HOSTED.has(code)) continue; // the v1 microstates deliberately sit over their host
      const others = smallWorld.countries
        .filter((c) => c.playable && c.code !== code)
        .map((c) => ({ c, box: countryBbox(c) }));
      for (const poly of of(bigWorld, code).polygons) {
        const box = bboxOf(poly);
        for (const { c, box: otherBox } of others) {
          if (!boxesTouch(box, otherBox)) continue;
          for (const otherPoly of c.polygons)
            expect(polygonsOverlap(poly, otherPoly), `${code} covers ${c.code}`).toBe(false);
        }
      }
    }
  }, 30_000);

  it('has no two enlarged small states covering each other', () => {
    for (const a of SMALL)
      for (const b of SMALL) {
        if (a === b) continue;
        for (const pa of of(bigWorld, a).polygons)
          for (const pb of of(bigWorld, b).polygons)
            expect(polygonsOverlap(pa, pb), `${a} covers ${b}`).toBe(false);
      }
  });
});
