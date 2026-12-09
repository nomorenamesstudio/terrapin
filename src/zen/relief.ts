// Zen relief look: the facet grid follows the screen so a carved cork board keeps a
// readable facet size from world view to the closest zoom, and elevation snaps to
// broad layers so shelves and trenches read as stacked cork sheets.
import { facetLevelForZoom } from '../globe/facets';

// Same target facet size as the Speedrun low-poly globe: big enough to read as carved
// cork, fine enough that a mountain range is several facets wide, not one flat plane.
export const ZEN_FACET_LEVEL_BIAS = 0;
export const ZEN_TERRACE_M = 900;

export function zenFacetLevelForZoom(zoom: number, height: number): number {
  return Math.max(2, Math.min(10, facetLevelForZoom(zoom, height) + ZEN_FACET_LEVEL_BIAS));
}

/** Snap metres of elevation to a flat cork layer. */
export function terraceElevation(elevationM: number, stepM = ZEN_TERRACE_M): number {
  return Math.round(elevationM / stepM) * stepM;
}
