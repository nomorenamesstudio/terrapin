import { geoArea, geoContains } from 'd3-geo';
import type { Country, LonLat, Polygon, WorldData } from '../types';

// A GeoJSON MultiPolygon view of a Country; our Polygon = GeoJSON polygon coordinates.
type MultiPolygon = { type: 'MultiPolygon'; coordinates: Polygon[] };

interface CountryMeta {
  bbox: [number, number, number, number]; // lon min, lat min, lon max, lat max
  area: number;
}

// Country objects come straight from JSON and never change, so their bbox and area
// can be derived once and cached per object.
const meta = new WeakMap<Country, CountryMeta>();

function metaOf(c: Country): CountryMeta {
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
export function countryAt(data: WorldData, p: LonLat): Country | null {
  let best: Country | null = null;
  let bestArea = Infinity;
  for (const c of data.countries) {
    const m = metaOf(c);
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
