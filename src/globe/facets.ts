// The low-poly facet grid is a geodesic icosphere projected onto the surface in the
// fragment shader. Its level follows the zoom so a facet keeps a readable size on
// screen instead of becoming one giant triangle at close range.
import { FOV_DEG } from './controls';

export const FACET_MIN = 3;
export const FACET_MAX = 12;
// Average edge of a level-3 icosphere face, in radians.
const LEVEL3_EDGE = 0.138;
// Aim for roughly this many CSS pixels per facet edge.
const TARGET_PX = 28;

export function facetLevelForZoom(zoom: number, height: number): number {
  const focal = Math.max(1, height) / (2 * Math.tan((FOV_DEG / 2) * Math.PI / 180));
  const scale = (LEVEL3_EDGE * focal) / (TARGET_PX * Math.max(zoom, 1e-9));
  const level = Math.round(FACET_MIN + Math.log2(scale));
  return Math.max(FACET_MIN, Math.min(FACET_MAX, level));
}
