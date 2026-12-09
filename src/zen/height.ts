// Height-field maths for the Zen globe. The baked map is equirectangular, north at
// row 0, and packs a signed elevation into the red and green channels (16 bits) so
// the same file can drive vertex displacement and the shader's normal map.
import { EARTH_RADIUS_M, HEIGHT_MAX_M, HEIGHT_MIN_M, RELIEF } from './config.ts';

export type HeightField = { data: Float32Array; width: number; height: number };

export type ElevationGrid = {
  values: ArrayLike<number>;
  width: number;
  height: number;
  lon0: number; // coordinate of the first sample, not a pixel corner
  lat0: number;
  lonStep: number;
  latStep: number;
};

export const H_MIN_M = HEIGHT_MIN_M;
export const H_MAX_M = HEIGHT_MAX_M;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export function encodeHeightValue(h: number): [number, number] {
  const q = Math.round(
    (clamp(h, H_MIN_M, H_MAX_M) - H_MIN_M) / (H_MAX_M - H_MIN_M) * 65535,
  );
  return [(q >> 8) & 255, q & 255];
}

export function decodeHeightValue(hi: number, lo: number): number {
  return H_MIN_M + ((hi * 256 + lo) / 65535) * (H_MAX_M - H_MIN_M);
}

export function decodeHeightPixels(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
  channels: number,
): HeightField {
  const data = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++)
    data[i] = decodeHeightValue(pixels[i * channels], pixels[i * channels + 1]);
  return { data, width, height };
}

const sourceValue = (grid: ElevationGrid, x: number, y: number): number => {
  const v = grid.values[y * grid.width + x];
  return Number.isFinite(v) && v > -90_000 ? v : 0;
};

const sampleSource = (grid: ElevationGrid, lon: number, lat: number): number => {
  let fx = (lon - grid.lon0) / grid.lonStep;
  fx = ((fx % grid.width) + grid.width) % grid.width; // the source wraps in longitude
  const fy = clamp((lat - grid.lat0) / grid.latStep, 0, grid.height - 1);
  const x0 = Math.floor(fx) % grid.width;
  const x1 = (x0 + 1) % grid.width;
  const y0 = Math.floor(fy);
  const y1 = Math.min(grid.height - 1, y0 + 1);
  const tx = fx - Math.floor(fx);
  const ty = fy - y0;
  const a = sourceValue(grid, x0, y0) * (1 - tx) + sourceValue(grid, x1, y0) * tx;
  const b = sourceValue(grid, x0, y1) * (1 - tx) + sourceValue(grid, x1, y1) * tx;
  return a * (1 - ty) + b * ty;
};

/** Equal-angle source -> north-up equirectangular field. Output row 0 is 90N. */
export function resampleElevation(
  grid: ElevationGrid,
  width: number,
  height: number,
): HeightField {
  const data = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const lat = 90 - ((y + 0.5) / height) * 180;
    for (let x = 0; x < width; x++) {
      const lon = -180 + ((x + 0.5) / width) * 360;
      data[y * width + x] = sampleSource(grid, lon, lat);
    }
  }
  return { data, width, height };
}

/** Bilinear elevation in metres at lon/lat. Handles the antimeridian and poles. */
export function heightAt(field: HeightField, lon: number, lat: number): number {
  const w = field.width;
  const h = field.height;
  let fx = ((lon + 180) / 360) * w - 0.5;
  fx = ((fx % w) + w) % w;
  const fy = clamp(((90 - lat) / 180) * h - 0.5, 0, h - 1);
  const x0 = Math.floor(fx) % w;
  const x1 = (x0 + 1) % w;
  const y0 = Math.floor(fy);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = fx - Math.floor(fx);
  const ty = fy - y0;
  const a = field.data[y0 * w + x0] * (1 - tx) + field.data[y0 * w + x1] * tx;
  const b = field.data[y1 * w + x0] * (1 - tx) + field.data[y1 * w + x1] * tx;
  return a * (1 - ty) + b * ty;
}

/** Separable box blur, used only to keep the baked normal map from going noisy. */
export function blurHeight(field: HeightField, radius: number): HeightField {
  const { width: w, height: h } = field;
  const temp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const n = radius * 2 + 1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += field.data[y * w + ((x + k + w) % w)];
      temp[y * w + x] = sum / n;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += temp[clamp(y + k, 0, h - 1) * w + x];
      out[y * w + x] = sum / n;
    }
  return { data: out, width: w, height: h };
}

/**
 * Tangent-space normals for a north-up height map. X tilts west for an east-facing
 * slope, Y tilts south for a north-facing slope; Z is 255 on flat ground.
 */
export function normalFromHeight(field: HeightField, relief = RELIEF): {
  data: Uint8Array;
  width: number;
  height: number;
} {
  const w = field.width;
  const h = field.height;
  const out = new Uint8Array(w * h * 3);
  const dLon = (2 * Math.PI) / w;
  const dLat = Math.PI / h;
  const at = (x: number, y: number): number =>
    field.data[clamp(y, 0, h - 1) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) {
    const lat = ((90 - ((y + 0.5) / h) * 180) * Math.PI) / 180;
    const cosLat = Math.max(0.05, Math.cos(lat));
    for (let x = 0; x < w; x++) {
      const riseE =
        (relief * (at(x + 1, y) - at(x - 1, y))) / (2 * dLon) / EARTH_RADIUS_M;
      const riseN =
        (relief * (at(x, y - 1) - at(x, y + 1))) / (2 * dLat) / EARTH_RADIUS_M;
      const sx = clamp(riseE / cosLat, -2.8, 2.8);
      const sy = clamp(riseN, -2.8, 2.8);
      const inv = 1 / Math.hypot(sx, sy, 1);
      const i = (y * w + x) * 3;
      out[i] = Math.round((-sx * inv * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round((-sy * inv * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
    }
  }
  return { data: out, width: w, height: h };
}

/** Surface radius in globe units (globe radius = 1). */
export function surfaceRadius(elevationM: number): number {
  return 1 + (RELIEF * elevationM) / EARTH_RADIUS_M;
}
