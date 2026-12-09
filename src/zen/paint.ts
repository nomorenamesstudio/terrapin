// Paint-reveal timing and country-size normalisation. The shader does the actual
// spread; these are the numbers it is driven by, kept pure so tests can pin them.
import { geoDistance } from 'd3-geo';
import { DRY_MS, PAINT_DURATION_MS } from './config';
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

export type PaintReveal = { maxAngle: number; feather: number; noise: number };

/**
 * One reveal's clock. `start` is null until the first frame actually draws it, so a
 * stalled request (or the very first paint, before a frame is available) cannot jump
 * the reveal forward. Every step uses the same animation-frame clock the renderer
 * uses, never a second wall clock.
 */
export type RevealTiming = { start: number | null; reveal: PaintReveal; done: boolean };
export type RevealStep = { radius: number; wet: number; done: boolean };

export function advanceReveal(record: RevealTiming, now: number): RevealStep {
  if (record.start === null) record.start = now;
  const elapsed = now - record.start;
  return {
    radius: revealRadius(elapsed, record.reveal.maxAngle),
    wet: Math.max(0, 1 - elapsed / DRY_MS),
    done: elapsed >= Math.max(PAINT_DURATION_MS, DRY_MS) + 50,
  };
}

/** The reveal numbers for one country painted from one pin. */
export function paintReveal(country: Country, pin: LonLat): PaintReveal {
  const baseMax = maxRevealAngle(country, pin);
  const feather = Math.max(1e-5, Math.min(0.0025, baseMax * 0.14));
  const noise = edgeNoise(baseMax);
  // Reach past the farthest vertex by the noise + feather, so the ragged edge
  // still finishes over the whole country at 1.8 s.
  const maxAngle = Math.min(Math.PI, baseMax + noise + feather);
  return { maxAngle, feather, noise };
}

/**
 * Alpha at one surface point, mirroring the paint shader. `noiseValue` is the
 * signed fbm offset in [-0.5, 0.5]; the shader's edge is radius + noiseValue*noise.
 */
export function revealAlpha(
  angle: number,
  radius: number,
  reveal: PaintReveal,
  noiseValue: number,
): number {
  const edge = radius + noiseValue * reveal.noise;
  const t = clamp((angle - (edge - reveal.feather)) / reveal.feather, 0, 1);
  return 1 - t * t * (3 - 2 * t);
}
