import { FOV_DEG } from '../src/globe/controls';
import { describe, expect, it } from 'vitest';
import {
  ZEN_TERRACE_M,
  terraceElevation,
  zenFacetLevelForZoom,
} from '../src/zen/relief';

const DEG = Math.PI / 180;
const LEVEL3_EDGE = 0.138;
const facetPx = (zoom: number, height = 844): number => {
  const level = zenFacetLevelForZoom(zoom, height);
  const edge = LEVEL3_EDGE / 2 ** (level - 3);
  const focal = height / (2 * Math.tan((FOV_DEG / 2) * DEG));
  return (edge * focal) / Math.max(zoom, 1e-9);
};

describe('zen facet level', () => {
  it('keeps a readable facet size from world view to the closest Zen zoom', () => {
    // A phone at the three zoom bands the brief calls out: world, region, closest.
    for (const zoom of [1.5, 0.5, 0.1]) {
      const px = facetPx(zoom);
      expect(px, `zoom ${zoom}`).toBeGreaterThanOrEqual(24);
      expect(px, `zoom ${zoom}`).toBeLessThanOrEqual(72);
    }
  });

  it('gets finer as the camera closes in, and never runs away', () => {
    let previous = zenFacetLevelForZoom(3, 844);
    for (const zoom of [1.5, 1, 0.5, 0.3, 0.15, 0.1]) {
      const level = zenFacetLevelForZoom(zoom, 844);
      expect(level).toBeGreaterThanOrEqual(previous);
      previous = level;
    }
    expect(zenFacetLevelForZoom(1e-9, 844)).toBeLessThanOrEqual(10);
    expect(zenFacetLevelForZoom(100, 844)).toBeGreaterThanOrEqual(2);
  });

  it('adapts to a taller screen so facets stay readable rather than shrinking', () => {
    expect(zenFacetLevelForZoom(0.1, 1600)).toBeGreaterThanOrEqual(zenFacetLevelForZoom(0.1, 844));
  });
});

describe('zen cork terracing', () => {
  it('snaps elevation to flat cork layers', () => {
    expect(terraceElevation(ZEN_TERRACE_M * 0.4)).toBe(0);
    expect(terraceElevation(ZEN_TERRACE_M * 0.6)).toBe(ZEN_TERRACE_M);
    expect(terraceElevation(-ZEN_TERRACE_M * 0.6)).toBe(-ZEN_TERRACE_M);
    expect(terraceElevation(terraceElevation(4321))).toBe(terraceElevation(4321));
  });

  it('keeps mountains, shelves and trenches in visibly different layers', () => {
    const layers = new Set(
      [8848, 5000, 2500, 0, -200, -2000, -6000, -9500].map((h) => terraceElevation(h)),
    );
    expect(layers.size).toBeGreaterThanOrEqual(6);
    expect(terraceElevation(8848)).toBeGreaterThan(terraceElevation(0));
    expect(terraceElevation(-9500)).toBeLessThan(terraceElevation(-2000));
  });

  it('stays monotonic, so a step can never turn a hill into a hole', () => {
    let previous = terraceElevation(-12_000);
    for (let h = -12_000; h <= 9_000; h += 137) {
      const stepped = terraceElevation(h);
      expect(stepped).toBeGreaterThanOrEqual(previous);
      previous = stepped;
    }
  });
});
