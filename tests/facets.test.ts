import { describe, expect, it } from 'vitest';
import { FACET_MIN, FACET_MAX, facetLevelForZoom } from '../src/globe/facets';

describe('low-poly facet level', () => {
  it('is coarse at the overview and much finer when zoomed in', () => {
    const overview = facetLevelForZoom(1.5, 844);
    const close = facetLevelForZoom(0.15, 844);
    const veryClose = facetLevelForZoom(0.0025, 844);
    expect(overview).toBeGreaterThanOrEqual(FACET_MIN);
    expect(overview).toBeLessThanOrEqual(6);
    expect(close).toBeGreaterThan(overview);
    expect(veryClose).toBeGreaterThan(close);
    expect(veryClose).toBeLessThanOrEqual(FACET_MAX);
  });

  it('never drops below the minimum whole level and never above the maximum', () => {
    expect(facetLevelForZoom(100, 844)).toBe(FACET_MIN);
    expect(facetLevelForZoom(1e-9, 844)).toBe(FACET_MAX);
  });

  it('is monotonic across the whole zoom range', () => {
    let previous = FACET_MIN;
    for (const zoom of [3, 1.5, 0.8, 0.5, 0.3, 0.15, 0.08, 0.03, 0.01, 0.0025]) {
      const level = facetLevelForZoom(zoom, 844);
      expect(level).toBeGreaterThanOrEqual(previous);
      previous = level;
    }
  });

  it('adapts to the screen height so facets keep a readable pixel size', () => {
    // A taller screen sees more surface per pixel at the same camera height.
    expect(facetLevelForZoom(0.15, 1600)).toBeGreaterThanOrEqual(facetLevelForZoom(0.15, 844));
  });
});
