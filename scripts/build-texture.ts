// Bakes the Atlas look into public/textures/ from NASA Blue Marble topography and
// bathymetry (public domain). The source is cached in .cache/ (a copy ships with the
// mockup at .cache/mock/earth.jpg); nothing is fetched at runtime.
//
// land.jpg: the toned map with every water pixel replaced by parchment, so a country
// mesh can never pick up water colours — the coast comes from the polygon edges.
// ocean.jpg: the full toned map (bathymetry water + toned land) for the sphere.
import { copyFileSync, existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const URL_SRC =
  'https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/august/world.topo.bathy.200408.3x5400x2700.jpg';
const CACHE = '.cache/earth.jpg';
const MAX_W = 4096;

export type RGB = [number, number, number];

/** Water in the source image: blue dominates. */
export const WATER = (r: number, g: number, b: number): boolean => b > r + 8 && b > g;

/** The owner's Atlas tone, ported from the mockup: blues to bathymetry, snow to
 *  parchment, land to atlas ochres and olives that darken with the light. */
export const TONE = (r: number, g: number, b: number): RGB => {
  if (WATER(r, g, b)) {
    const k = Math.min(1, b / 90);
    return [70 + 60 * k, 120 + 55 * k, 130 + 50 * k];
  }
  const l = (r * 0.3 + g * 0.6 + b * 0.1) / 255;
  const green = Math.max(0, Math.min(1, (g - r + 14) / 28));
  if (l > 0.72) return [238, 234, 222]; // snow
  const s = 0.72 + l * 0.7;
  return [(206 - 80 * green) * s, (176 - 6 * green) * s, (112 - 24 * green) * s];
};

const PARCHMENT: RGB = [238, 234, 222]; // what replaces water in the land map

async function source(): Promise<string> {
  if (existsSync(CACHE)) return CACHE;
  if (existsSync('.cache/mock/earth.jpg')) {
    copyFileSync('.cache/mock/earth.jpg', CACHE);
    return CACHE;
  }
  const res = await fetch(URL_SRC);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching Blue Marble`);
  const buf = Buffer.from(await res.arrayBuffer());
  await mkdir('.cache', { recursive: true });
  await writeFile(CACHE, buf);
  return CACHE;
}

async function main(): Promise<void> {
  const raw = await sharp(await source())
    .resize({ width: MAX_W, withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = raw.info;

  const toned = Buffer.alloc(w * h * 3);
  const landOnly = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const r = raw.data[i * 3];
    const g = raw.data[i * 3 + 1];
    const b = raw.data[i * 3 + 2];
    const t = TONE(r, g, b);
    toned.set(t, i * 3);
    landOnly.set(WATER(r, g, b) ? PARCHMENT : t, i * 3);
  }

  await mkdir('public/textures', { recursive: true });
  const rawOpts = { raw: { width: w, height: h, channels: 3 as const } };
  await sharp(landOnly, rawOpts).jpeg({ quality: 82 }).toFile('public/textures/land.jpg');
  await sharp(toned, rawOpts)
    .resize(2048, 1024)
    .jpeg({ quality: 80 })
    .toFile('public/textures/ocean.jpg');
  console.log(`baked land.jpg ${w}x${h} and ocean.jpg 2048x1024 into public/textures`);
}

main();
