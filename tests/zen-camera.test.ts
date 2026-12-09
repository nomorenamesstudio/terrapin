import { describe, expect, it } from 'vitest';
import { safeCameraDistance, visibleCapAngle } from '../src/zen/camera';
import { EARTH_RADIUS_M, RELIEF } from '../src/zen/config';

const flat = (): number => 1;
const everest = (): number => 1 + (RELIEF * 8848) / EARTH_RADIUS_M;

describe('visible surface cap', () => {
  it('is small close in and wide far out', () => {
    expect(visibleCapAngle(1.0025)).toBeLessThan(0.01);
    expect(visibleCapAngle(2.5)).toBeGreaterThan(0.4);
    expect(visibleCapAngle(2.5)).toBeLessThan(0.6);
  });
});

describe('safe camera distance', () => {
  it('is exactly 1 + zoom over a flat surface', () => {
    for (const zoom of [0.0025, 0.05, 1.5, 3]) {
      expect(safeCameraDistance(zoom, [0, 0], flat)).toBeCloseTo(1 + zoom, 10);
    }
  });

  it('stays above a peak under the aim point at closest zoom', () => {
    const d = safeCameraDistance(0.0025, [86.9, 28], everest);
    expect(d - everest()).toBeGreaterThanOrEqual(0.0025 - 1e-9);
  });

  it('also clears a peak at the edge of the visible cap', () => {
    // The cap at closest zoom is about 0.083 degrees; put the peak inside it.
    const peak: [number, number] = [0.08, 0];
    const sample = (lon: number, lat: number): number =>
      Math.hypot(lon - peak[0], lat) < 0.04 ? everest() : 1;
    const d = safeCameraDistance(0.0025, [0, 0], sample);
    expect(d).toBeGreaterThan(everest() + 0.002);
  });
});
