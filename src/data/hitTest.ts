import { geoArea, geoContains } from 'd3-geo';
import type { Country, LonLat, Polygon, WorldData } from '../types';

// A GeoJSON MultiPolygon view of a Country; our Polygon = GeoJSON polygon coordinates.
type MultiPolygon = { type: 'MultiPolygon'; coordinates: Polygon[] };

/**
 * The active world set: with `enlarged`, the variant countries (the measured small
 * states, plus hosts whose true-size holes are stale under the bigger shapes) replace
 * the same codes. Drawing and hit testing must both be fed the result of this one
 * function, so what is drawn is always what is judged.
 */
export function activeWorld(data: WorldData, enlarged: boolean): { countries: Country[] } {
  if (!enlarged) return { countries: data.countries };
  const variants = new Map(data.enlargedMicrostates.map((c) => [c.code, c]));
  return { countries: data.countries.map((c) => variants.get(c.code) ?? c) };
}

/**
 * The active world for one region: the same shapes as `activeWorld`, with `playable`
 * set exactly from the region's code list. Drawing and hit testing are both fed this.
 */
export function regionWorld(
  data: WorldData,
  codes: ReadonlySet<string>,
  enlarged: boolean,
): { countries: Country[] } {
  const { countries } = activeWorld(data, enlarged);
  return {
    countries: countries.map((c) =>
      c.playable === codes.has(c.code) ? c : { ...c, playable: codes.has(c.code) },
    ),
  };
}

export interface CountryMeta {
  bbox: [number, number, number, number]; // lon min, lat min, lon max, lat max
  area: number;
}

// Country objects come straight from JSON and never change, so their bbox and area
// can be derived once and cached per object.
const meta = new WeakMap<Country, CountryMeta>();

/** Seeds the cache with metadata computed off the main thread. */
export function setCountryMeta(c: Country, m: CountryMeta): void {
  meta.set(c, m);
}

export function countryMeta(c: Country): CountryMeta {
  let m = meta.get(c);
  if (!m) {
    let minX = 180;
    let minY = 90;
    let maxX = -180;
    let maxY = -90;
    for (const poly of c.polygons)
      for (const ring of poly)
        for (const [x, y] of ring) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
    m = {
      bbox: [minX, minY, maxX, maxY],
      area: geoArea({ type: 'MultiPolygon', coordinates: c.polygons } satisfies MultiPolygon),
    };
    meta.set(c, m);
  }
  return m;
}

/** The smallest containing country by spherical area, or null over ocean. */
export function countryAt(
  data: Pick<WorldData, 'countries'>,
  p: LonLat,
): Country | null {
  let best: Country | null = null;
  let bestArea = Infinity;
  for (const c of data.countries) {
    const m = countryMeta(c);
    const [minX, minY, maxX, maxY] = m.bbox;
    if (p[0] < minX || p[0] > maxX || p[1] < minY || p[1] > maxY) continue; // bbox prefilter
    if (m.area >= bestArea) continue; // can never beat the current best
    if (!geoContains({ type: 'MultiPolygon', coordinates: c.polygons } satisfies MultiPolygon, p))
      continue;
    best = c;
    bestArea = m.area;
  }
  return best;
}
