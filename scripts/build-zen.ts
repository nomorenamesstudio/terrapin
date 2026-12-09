// Bakes the Zen globe art from public-domain sources:
//   - NOAA ETOPO 2022 60 arc-second topography/bathymetry, subsampled 5:1 through
//     ERDDAP (~37 MB) -> height.png (16-bit packed, 4096x2048) + normal.png
//   - NASA Blue Marble (the same topo/bathy 5400x2700 JPEG as the Atlas bake, ~2.3 MB)
//     -> a Kuwahara-painterly paint.jpg (4096x2048)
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
      // slight warm, saturated grade plus a shadow lift, so the paint reads as a
      // finished painting rather than a dark satellite photo
      const l = bestMean[0] * 0.299 + bestMean[1] * 0.587 + bestMean[2] * 0.114;
      for (let c = 0; c < channels; c++) {
        const saturated = l + (bestMean[c] - l) * 1.22;
        const warm = c === 0 ? saturated * 1.035 : c === 2 ? saturated * 0.975 : saturated;
        const lifted = 255 * (1 - Math.exp(-Math.max(0, warm) / 90));
        out[i + c] = Math.max(0, Math.min(255, Math.round(lifted)));
      }
    }
  }
  return out;
}

// ---- bake ----

async function bakeHeights(): Promise<{
  field: ReturnType<typeof resampleElevation>;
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

  const field = resampleElevation(
    { values: z, width: lon.length, height: lat.length, lon0: lon[0], lat0: lat[0], lonStep, latStep },
    HEIGHT_W,
    HEIGHT_H,
  );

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
  await sharp(rgba, { raw: { width: HEIGHT_W, height: HEIGHT_H, channels: 4 } })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toFile(`${OUT}/height.png`);

  // A wider blur keeps 5-arc-minute source noise from turning the normal map into
  // sparkle; the height map itself stays exact for displacement and pins.
  const normals = normalFromHeight(blurHeight(field, 2), RELIEF_NORMAL);
  await sharp(Buffer.from(normals.data), {
    raw: { width: normals.width, height: normals.height, channels: 3 },
  })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toFile(`${OUT}/normal.png`);

  console.log(
    `ETOPO subset: ${lon.length}x${lat.length} (${dims.map((d) => d.length).join('x')})`,
  );
  console.log(`height range: ${min.toFixed(0)}..${max.toFixed(0)} m`);
  return { field, min, max };
}

async function bakePaint(): Promise<void> {
  const src = await cached(MARBLE_URL, MARBLE_CACHE, MARBLE_FALLBACK);
  const small = await sharp(src).resize(2048, 1024, { fit: 'fill' }).removeAlpha().raw().toBuffer({
    resolveWithObject: true,
  });
  const painted = kuwahara(small.data, small.info.width, small.info.height, 4);
  await sharp(Buffer.from(painted), {
    raw: { width: small.info.width, height: small.info.height, channels: 3 },
  })
    .resize(4096, 2048, { fit: 'fill', kernel: 'lanczos3' })
    .jpeg({ quality: 90, chromaSubsampling: '4:4:4' })
    .toFile(`${OUT}/paint.jpg`);
}

async function main(): Promise<void> {
  await mkdir(OUT, { recursive: true });
  const heights = await bakeHeights();
  await bakePaint();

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

  const files = ['height.png', 'normal.png', 'paint.jpg'];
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
        painted: { width: 4096, height: 2048 },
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
    `zen textures: ${files.map((f) => `${f} ${(sizes[f] / 1e6).toFixed(1)} MB`).join(', ')}`,
  );
  console.log(`downloaded this run: ${(downloaded / 1e6).toFixed(1)} MB`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();
