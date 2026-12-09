// Paint-reveal timing and country-size normalisation. The shader does the actual
// spread; these are the numbers it is driven by, kept pure so tests can pin them.
import { geoDistance } from 'd3-geo';
import { PAINT_DURATION_MS } from './config';
import type { Country, LonLat } from '../types';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Radius in radians at elapsed ms. Ease-out: quick wet spread, settled edge. */
export function revealRadius(elapsedMs: number, maxAngle: number): number {
  const t = clamp(elapsedMs / PAINT_DURATION_MS, 0, 1);
  return maxAngle * (1 - (1 - t) ** 3);
}

/** Great-circle distance from the pin to the farthest polygon vertex. */
export function maxRevealAngle(country: Country, pin: LonLat): number {
  let max = 0;
  for (const poly of country.polygons)
    for (const ring of poly)
      for (const p of ring) max = Math.max(max, geoDistance(pin, p));
  return max;
}

/** fbm edge amplitude in radians. Small countries get a proportionally finer edge. */
export function edgeNoise(maxAngle: number): number {
  return Math.min(maxAngle * 0.28, 0.11);
}
