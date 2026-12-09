// Bakes the Zen globe art from public-domain sources:
//   - NOAA ETOPO 2022 60 arc-second topography/bathymetry, subsampled 5:1 through
//     ERDDAP (~37 MB) -> height.webp (16-bit packed, 2048x1024) + normal.webp
//     (4096x2048, derived from a 4k field before the height is downsampled)
//   - NASA Blue Marble (the same topo/bathy 5400x2700 JPEG as the Atlas bake, ~2.3 MB)
//     -> a Kuwahara-painterly paint.webp (4096x2048), land colour bled through the sea
// Downloads land in .cache/ (gitignored) and are treated as data only. No new
// dependency is needed: the small NetCDF-3 subset is decoded by scripts/zen-netcdf.ts.
import { existsSync } from 'node:fs';
import { copyFileSync } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import {
  HEIGHT_H,
  HEIGHT_MAX_M,
  HEIGHT_MIN_M,
  HEIGHT_W,
  NORMAL_H,
  NORMAL_W,
  PAINT_H,
  PAINT_W,
  RELIEF,
  RELIEF_NORMAL,
} from '../src/zen/config.ts';
import { blurHeight, encodeHeightValue, heightAt, normalFromHeight, resampleElevation } from '../src/zen/height.ts';
import { parseNetCDF, readNumeric } from './zen-netcdf.ts';

const ETOPO_URL =
  'https://oceanwatch.pifsc.noaa.gov/erddap/griddap/ETOPO_2022_v1_60s.nc' +
  '?z%5B(-90):5:(90)%5D%5B(0):5:(360)%5D';
const ETOPO_CACHE = '.cache/zen/etopo60s_s5.nc';
const MARBLE_URL =
  'https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/august/world.topo.bathy.200408.3x5400x2700.jpg';
const MARBLE_CACHE = '.cache/zen/blue-marble.jpg';
const MARBLE_FALLBACK = '.cache/earth.jpg';
const OUT = 'public/zen';
// The paint texture is only ever sampled inside a painted country, so every water
// texel can take its nearest land colour. That removes any chance of a blue fringe
// from a coast that does not line up with the judged polygon.
const seaFill = 1_000_000;

/**
 * Water in the bake: ETOPO says sea, or the pixel still reads as water (blue or
 * teal) after the source image's coast drifts a few km from the judged coast.
 */
function seaMask(
  rgb: Uint8Array,
  w: number,
  h: number,
  field: { data: Float32Array; width: number; height: number },
  step: number,
): Uint8Array {
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const r = rgb[i * 3];
      const g = rgb[i * 3 + 1];
      const b = rgb[i * 3 + 2];
      const colourWater = b > r + 4 && b > g - 10;
      const sea = field.data[Math.round(y * step) * field.width + Math.round(x * step)] <= 0;
      mask[i] = colourWater || sea ? 1 : 0;
    }
  return mask;
}

function landMaskFromWater(water: Uint8Array): Uint8Array {
  const land = new Uint8Array(water.length);
  for (let i = 0; i < water.length; i++) land[i] = water[i] ? 0 : 1;
  return land;
}

let downloaded = 0;

async function cached(url: string, path: string, fallback?: string): Promise<string> {
  if (existsSync(path)) return path;
  if (fallback && existsSync(fallback)) {
    await mkdir(dirname(path), { recursive: true });
    copyFileSync(fallback, path);
    return path;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, buf);
  downloaded += buf.length;
  return path;
}

// ---- Kuwahara ----

type Sat = { w: number; data: Float64Array };

function integral(values: Float32Array | Uint8Array, w: number, h: number): Sat {
  const ww = w + 1;
  const data = new Float64Array(ww * (h + 1));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = values[y * w + x];
      data[(y + 1) * ww + (x + 1)] =
        v + data[y * ww + (x + 1)] + data[(y + 1) * ww + x] - data[y * ww + x];
    }
  return { w: ww, data };
}

const rect = (sat: Sat, x0: number, y0: number, x1: number, y1: number): number =>
  sat.data[y1 * sat.w + x1] -
  sat.data[y0 * sat.w + x1] -
  sat.data[y1 * sat.w + x0] +
  sat.data[y0 * sat.w + x0];

/**
 * Kuwahara: for each pixel pick the overlapping quadrant with the lowest summed
 * per-channel variance and use its mean colour. Integral images keep it O(pixels)
 * instead of O(pixels * window).
 */
export function kuwahara(
  src: Uint8Array,
  w: number,
  h: number,
  radius: number,
): Uint8Array {
  const channels = 3;
  const means: Sat[] = [];
  const sqs: Sat[] = [];
  for (let c = 0; c < channels; c++) {
    const values = new Uint8Array(w * h);
    const squares = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const v = src[i * channels + c];
      values[i] = v;
      squares[i] = v * v;
    }
    const mean = integral(values, w, h);
    const sq = integral(squares, w, h);
    means.push(mean);
    sqs.push(sq);
  }
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let bestVar = Infinity;
      let bestMean = [0, 0, 0];
      for (let q = 0; q < 4; q++) {
        const x0 = Math.max(0, q === 0 || q === 2 ? x - radius : x);
        const x1 = Math.min(w, q < 2 ? x + 1 : x + radius + 1);
        const y0 = Math.max(0, q < 2 ? y - radius : y);
        const y1 = Math.min(h, q === 0 || q === 1 ? y + 1 : y + radius + 1);
        const n = (x1 - x0) * (y1 - y0);
        if (n === 0) continue;
        let variance = 0;
        const mean = [0, 0, 0];
        for (let c = 0; c < channels; c++) {
          const m = rect(means[c], x0, y0, x1, y1) / n;
          const m2 = rect(sqs[c], x0, y0, x1, y1) / n;
          mean[c] = m;
          variance += Math.max(0, m2 - m * m);
        }
        if (variance < bestVar) {
          bestVar = variance;
          bestMean = mean;
        }
      }
      const i = (y * w + x) * 3;
      // warm, saturated grade plus a shadow lift, so the paint reads as a finished
      // painting rather than a dark satellite photo
      const l = bestMean[0] * 0.299 + bestMean[1] * 0.587 + bestMean[2] * 0.114;
      for (let c = 0; c < channels; c++) {
        const saturated = l + (bestMean[c] - l) * 1.32;
        const warm = c === 0 ? saturated * 1.05 : c === 2 ? saturated * 0.955 : saturated;
        const lifted = 255 * (1 - Math.exp(-Math.max(0, warm) / 85));
        out[i + c] = Math.max(0, Math.min(255, Math.round(lifted)));
      }
    }
  }
  return out;
}

/**
 * Bleed the nearest land colour into coastal sea pixels. The Blue Marble coast does
 * not line up with the judged polygons to the texel, so without this a painted coast
 * shows a blue fringe. Two-pass chamfer propagation keeps it O(pixels).
 */
export function dilateLand(
  rgb: Uint8Array,
  land: Uint8Array,
  w: number,
  h: number,
  radius: number,
): void {
  const n = w * h;
  const dist = new Uint16Array(n);
  const nearest = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    if (land[i]) {
      dist[i] = 0;
      nearest[i] = i;
    } else {
      dist[i] = 0xffff;
      nearest[i] = -1;
    }
  }
  const relax = (a: number, b: number, cost: number): void => {
    if (b < 0 || b >= n || nearest[b] < 0) return;
    const d = dist[b] + cost;
    if (d < dist[a]) {
      dist[a] = d;
      nearest[a] = nearest[b];
    }
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (nearest[i] === i) continue;
      if (x > 0) relax(i, i - 1, 1);
      if (y > 0) relax(i, i - w, 1);
      if (x > 0 && y > 0) relax(i, i - w - 1, 2);
      if (x + 1 < w && y > 0) relax(i, i - w + 1, 2);
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (nearest[i] === i) continue;
      if (x + 1 < w) relax(i, i + 1, 1);
      if (y + 1 < h) relax(i, i + w, 1);
      if (x + 1 < w && y + 1 < h) relax(i, i + w + 1, 2);
      if (x > 0 && y + 1 < h) relax(i, i + w - 1, 2);
    }
  for (let i = 0; i < n; i++) {
    if (land[i] || nearest[i] < 0 || dist[i] > radius) continue;
    const from = nearest[i] * 3;
    rgb[i * 3] = rgb[from];
    rgb[i * 3 + 1] = rgb[from + 1];
    rgb[i * 3 + 2] = rgb[from + 2];
  }
}

// ---- bake ----

async function bakeHeights(): Promise<{
  field: ReturnType<typeof resampleElevation>;
  detail: ReturnType<typeof resampleElevation>;
  min: number;
  max: number;
}> {
  const src = await cached(ETOPO_URL, ETOPO_CACHE);
  const nc = parseNetCDF(await readFile(src));
  const lat = readNumeric(nc, 'latitude');
  const lon = readNumeric(nc, 'longitude');
  const z = readNumeric(nc, 'z');
  const dims = nc.dimensions.filter((d) => d.name === 'latitude' || d.name === 'longitude');
  if (lat.length < 2 || lon.length < 2) throw new Error('ETOPO subset has no grid');
  if (z.length !== lat.length * lon.length)
    throw new Error(`ETOPO z length ${z.length} != ${lat.length * lon.length}`);
  const lonStep = lon[1] - lon[0];
  const latStep = lat[1] - lat[0];
  if (lonStep <= 0) throw new Error('ETOPO longitudes are not ascending; refusing to guess orientation');

  // Detail is baked once at 4k: shading needs it, displacement does not. The packed
  // height map is a box-downsample of this, so the two stay registered.
  const detail = resampleElevation(
    { values: z, width: lon.length, height: lat.length, lon0: lon[0], lat0: lat[0], lonStep, latStep },
    NORMAL_W,
    NORMAL_H,
  );

  const field = {
    data: new Float32Array(HEIGHT_W * HEIGHT_H),
    width: HEIGHT_W,
    height: HEIGHT_H,
  };
  const sx = NORMAL_W / HEIGHT_W;
  const sy = NORMAL_H / HEIGHT_H;
  for (let y = 0; y < HEIGHT_H; y++)
    for (let x = 0; x < HEIGHT_W; x++) {
      let sum = 0;
      for (let j = 0; j < sy; j++)
        for (let i = 0; i < sx; i++) sum += detail.data[(y * sy + j) * NORMAL_W + x * sx + i];
      field.data[y * HEIGHT_W + x] = sum / (sx * sy);
    }

  const rgba = Buffer.alloc(HEIGHT_W * HEIGHT_H * 4);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < HEIGHT_W * HEIGHT_H; i++) {
    const h = field.data[i];
    if (h < min) min = h;
    if (h > max) max = h;
    const [hi, lo] = encodeHeightValue(h);
    rgba[i * 4] = hi;
    rgba[i * 4 + 1] = lo;
    rgba[i * 4 + 2] = h >= 0 ? 255 : 0; // land mask, handy for tinting
    rgba[i * 4 + 3] = 255;
  }
  await mkdir(OUT, { recursive: true });
  // Lossless: the two channels are one 16-bit elevation.
  await sharp(rgba, { raw: { width: HEIGHT_W, height: HEIGHT_H, channels: 4 } })
    .webp({ lossless: true, effort: 6 })
    .toFile(`${OUT}/height.webp`);

  const normals = normalFromHeight(blurHeight(detail, 2), RELIEF_NORMAL);
  await sharp(Buffer.from(normals.data), {
    raw: { width: normals.width, height: normals.height, channels: 3 },
  })
    .webp({ quality: 90, effort: 6, smartSubsample: true })
    .toFile(`${OUT}/normal.webp`);

  console.log(
    `ETOPO subset: ${lon.length}x${lat.length} (${dims.map((d) => d.length).join('x')})`,
  );
  console.log(`height range: ${min.toFixed(0)}..${max.toFixed(0)} m`);
  return { field, detail, min, max };
}

async function bakePaint(detail: { data: Float32Array; width: number; height: number }): Promise<void> {
  const src = await cached(MARBLE_URL, MARBLE_CACHE, MARBLE_FALLBACK);
  const small = await sharp(src).resize(2048, 1024, { fit: 'fill' }).removeAlpha().raw().toBuffer({
    resolveWithObject: true,
  });
  // Bleed land over the sea *before* the painterly filter. Kuwahara takes its
  // colour from a window, so any shelf or shelf-tinted water left near the coast
  // is pulled inland as a blue fringe when the country is painted. The ETOPO land
  // mask catches dark teal water; the colour test catches the few-km offset
  // between the Blue Marble coast and the judged coast.
  const smallWater = seaMask(
    small.data,
    small.info.width,
    small.info.height,
    detail,
    detail.width / small.info.width,
  );
  dilateLand(
    small.data,
    landMaskFromWater(smallWater),
    small.info.width,
    small.info.height,
    seaFill,
  );

  const painted = kuwahara(small.data, small.info.width, small.info.height, 5);
  const paint = await sharp(Buffer.from(painted), {
    raw: { width: small.info.width, height: small.info.height, channels: 3 },
  })
    .resize(PAINT_W, PAINT_H, { fit: 'fill', kernel: 'lanczos3' })
    .raw()
    .toBuffer();
  // Purple/teal edges left by the upscale and the filter are water too. The judged
  // coast can differ from the image coast by a few km; land colour is the only
  // colour a painted country may show.
  const paintWater = seaMask(paint, PAINT_W, PAINT_H, detail, detail.width / PAINT_W);
  dilateLand(paint, landMaskFromWater(paintWater), PAINT_W, PAINT_H, seaFill);
  await sharp(paint, { raw: { width: PAINT_W, height: PAINT_H, channels: 3 } })
    .webp({ quality: 84, effort: 6 })
    .toFile(`${OUT}/paint.webp`);
}

async function main(): Promise<void> {
  await mkdir(OUT, { recursive: true });
  const heights = await bakeHeights();
  await bakePaint(heights.detail);

  const checks = {
    everest: heightAt(heights.field, 86.925, 27.988),
    mariana: heightAt(heights.field, 142.2, 11.35),
    andes: heightAt(heights.field, -70.0, -30.0),
    italy: heightAt(heights.field, 12.5, 42.5),
    bering: heightAt(heights.field, -170.0, 65.0),
  };
  if (checks.everest < 5000) throw new Error(`height map orientation check failed: Everest ${checks.everest}`);
  if (checks.mariana > -8000) throw new Error(`height map orientation check failed: Mariana ${checks.mariana}`);
  if (checks.italy <= 0) throw new Error(`height map land check failed: Italy ${checks.italy}`);
  if (checks.bering >= 0) throw new Error(`height map seam check failed: Bering ${checks.bering}`);

  const files = ['height.webp', 'normal.webp', 'paint.webp'];
  const sizes: Record<string, number> = {};
  for (const f of files) sizes[f] = (await stat(`${OUT}/${f}`)).size;
  const etopoBytes = (await stat(ETOPO_CACHE)).size;
  const marbleBytes = (await stat(MARBLE_CACHE)).size;
  await writeFile(
    `${OUT}/meta.json`,
    JSON.stringify(
      {
        source: 'NOAA ETOPO 2022 60 arc-second (subsampled 5:1) + NASA Blue Marble',
        relief: RELIEF,
        height: {
          width: HEIGHT_W,
          height: HEIGHT_H,
          encodedMin: HEIGHT_MIN_M,
          encodedMax: HEIGHT_MAX_M,
          actualMin: heights.min,
          actualMax: heights.max,
        },
        normal: { width: NORMAL_W, height: NORMAL_H },
        painted: { width: PAINT_W, height: PAINT_H },
        checks,
        files: sizes,
        sourceBytes: {
          etopo: etopoBytes,
          blueMarble: marbleBytes,
          total: etopoBytes + marbleBytes,
        },
        downloadedThisRun: downloaded,
      },
      null,
      2,
    ),
  );
  console.log(
    `zen textures: ${files.map((f) => `${f} ${(sizes[f] / 1e6).toFixed(2)} MB`).join(', ')}`,
  );
  console.log(
    `download total: ${(Object.values(sizes).reduce((a, b) => a + b, 0) / 1e6).toFixed(2)} MB`,
  );
  console.log(`downloaded this run: ${(downloaded / 1e6).toFixed(1)} MB`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();
