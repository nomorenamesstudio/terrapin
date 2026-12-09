// Camera safety for a displaced sphere. The camera looks straight down at the aim
// point, so it only has to clear the terrain inside the visible cap, not the whole
// globe. At the closest zoom that cap is about ten kilometres across.
import { FOV_DEG, MIN_ZOOM } from '../globe/controls';
import { ZEN_MIN_MARGIN } from './config';
import type { LonLat } from '../types';

const DEG = Math.PI / 180;

/** Angular radius on the sphere of the patch under a perspective camera. */
export function visibleCapAngle(distance: number, fovDeg = FOV_DEG): number {
  const d = Math.max(1 + 1e-6, distance);
  const half = (fovDeg * DEG) / 2;
  const sin = Math.sin(half);
  const disc = 1 - d * d * sin * sin;
  if (disc <= 0) return Math.asin(1 / d);
  const t = d * Math.cos(half) - Math.sqrt(disc);
  const px = t * sin;
  const pz = d - t * Math.cos(half);
  return Math.atan2(px, pz);
}

const destination = (from: LonLat, bearing: number, angle: number): LonLat => {
  const lat1 = from[1] * DEG;
  const lon1 = from[0] * DEG;
  const sinLat = Math.sin(lat1) * Math.cos(angle) + Math.cos(lat1) * Math.sin(angle) * Math.cos(bearing);
  const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat)));
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(angle) * Math.cos(lat1),
      Math.cos(angle) - Math.sin(lat1) * sinLat,
    );
  return [(lon2 / DEG + 540) % 360 - 180, lat2 / DEG];
};

/**
 * Distance from the globe centre that clears the highest sampled surface in the
 * visible cap, with ZEN_MIN_MARGIN above it. Never closer than 1 + zoom.
 */
export function safeCameraDistance(
  zoom: number,
  aim: LonLat,
  surfaceRadiusAt: (lon: number, lat: number) => number,
  fovDeg = FOV_DEG,
): number {
  let d = 1 + Math.max(MIN_ZOOM, zoom);
  for (let pass = 0; pass < 3; pass++) {
    const cap = Math.max(1e-6, visibleCapAngle(d, fovDeg));
    let surface = surfaceRadiusAt(aim[0], aim[1]);
    for (const f of [0.35, 0.7, 1]) {
      for (let k = 0; k < 24; k++) {
        const p = destination(aim, (k / 24) * Math.PI * 2, cap * f);
        surface = Math.max(surface, surfaceRadiusAt(p[0], p[1]));
      }
    }
    const needed = surface + ZEN_MIN_MARGIN;
    if (needed <= d) break;
    d = needed;
  }
  return d;
}
