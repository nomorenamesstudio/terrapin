// Border line segments for the fat-line renderer. Detailed segments are exactly the
// ring edges that buildCountryMesh already produces (the rings the hit test judges),
// split into coarse cells so the camera frustum can cull the far side and everything
// off screen. The far-view bands simplify copies of them for drawing only; the judged
// data is never touched.
import { buildCountryMesh, lonLatToVec, simplifyRing, vecToLonLat } from './mesh';
import type { Country } from '../types';

export const BORDER_CELL_DEG = 10;

export function detailedBorders(countries: Country[]): Float32Array {
  const chunks: Float32Array[] = [];
  let total = 0;
  for (const country of countries) {
    const { borders } = buildCountryMesh(country);
    if (borders.length === 0) continue;
    chunks.push(borders);
    total += borders.length;
  }
  const merged = new Float32Array(total);
  let at = 0;
  for (const c of chunks) {
    merged.set(c, at);
    at += c.length;
  }
  return merged;
}

export function overviewBorders(
  countries: Country[],
  toleranceDeg: number,
  liftAt: (code: string) => number = () => 1,
): Float32Array {
  const out: number[] = [];
  for (const country of countries) {
    const lift = liftAt(country.code);
    for (const poly of country.polygons)
      for (const ring of poly) {
        const simple = simplifyRing(ring, toleranceDeg);
        for (let n = 0; n < simple.length - 1; n++) {
          out.push(
            ...lonLatToVec(simple[n]).map((v) => v * lift),
            ...lonLatToVec(simple[n + 1]).map((v) => v * lift),
          );
        }
      }
  }
  return new Float32Array(out);
}

/** Split `[xyz xyz]` segment pairs into cells indexed by the segment midpoint. */
export function chunkBorders(
  segments: Float32Array,
  cellDeg = BORDER_CELL_DEG,
): Map<string, Float32Array> {
  const cells = new Map<string, number[]>();
  for (let i = 0; i + 5 < segments.length; i += 6) {
    const [lon, lat] = vecToLonLat([
      (segments[i] + segments[i + 3]) / 2,
      (segments[i + 1] + segments[i + 4]) / 2,
      (segments[i + 2] + segments[i + 5]) / 2,
    ]);
    const key = `${Math.floor((lon + 180) / cellDeg)}:${Math.floor((lat + 90) / cellDeg)}`;
    let cell = cells.get(key);
    if (!cell) cells.set(key, (cell = []));
    for (let f = 0; f < 6; f++) cell.push(segments[i + f]);
  }
  const out = new Map<string, Float32Array>();
  for (const [key, cell] of cells) out.set(key, new Float32Array(cell));
  return out;
}
