// Bakes a seamless, tileable cork-board tile: compressed granules with dark resin
// gaps, pores and fibres, plus a matching bump normal. The runtime samples it with a
// triplanar projection at two scales, so there are no UV seams, no pole stretch and
// no giant pore when the camera closes in.
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';

export const CORK_SIZE = 1024;
const OUT = 'public/zen';

const mod = (v: number, n: number): number => ((v % n) + n) % n;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (t: number): number => t * t * (3 - 2 * t);

// Integer hash in [0,1). Deterministic, so a rebake is byte-stable apart from WebP's
// own encoder behaviour.
function hash(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Value noise on a periodic lattice, so x+period and y+period wrap exactly. */
function valueNoise(x: number, y: number, periodX: number, periodY: number, seed: number): number {
  const fx = x * periodX;
  const fy = y * periodY;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = smooth(fx - x0);
  const ty = smooth(fy - y0);
  const at = (i: number, j: number): number =>
    hash(mod(i, periodX), mod(j, periodY), seed);
  const a = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx;
  const b = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
  return a * (1 - ty) + b * ty;
}

type Cell = { d1: number; d2: number; tone: number; id: number };

/**
 * Periodic Worley with one jittered point per cell and a random point radius. The
 * weighted distance `d / radius` gives cork granules of genuinely different sizes
 * rather than one uniform honeycomb.
 */
function worley(x: number, y: number, grid: number, seed: number): Cell {
  const fx = x * grid;
  const fy = y * grid;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  let d1 = Infinity;
  let d2 = Infinity;
  let tone = 0;
  let id = 0;
  // A point with radius 1.2 cells can win from two cells away; sample 5x5 to keep
  // the cell assignment exact (and therefore seamless at the tile edges).
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const cx = mod(ix + dx, grid);
      const cy = mod(iy + dy, grid);
      const jx = 0.08 + 0.84 * hash(cx, cy, seed);
      const jy = 0.08 + 0.84 * hash(cx, cy, seed + 11);
      const radius = 0.62 + 0.62 * hash(cx, cy, seed + 37);
      const px = (ix + dx + jx) / grid;
      const py = (iy + dy + jy) / grid;
      const d = Math.hypot(x - px, y - py) / radius;
      if (d < d1) {
        d2 = d1;
        d1 = d;
        tone = hash(cx, cy, seed + 23);
        id = cy * grid + cx;
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  return { d1, d2, tone, id };
}

export type CorkTile = { albedo: Uint8Array; normal: Uint8Array; size: number };

/** Generate the tile in memory. `size` is a power of two; tests use a small one. */
export function corkTile(size = CORK_SIZE): CorkTile {
  const heights = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 3);
  const normal = new Uint8Array(size * size * 3);
  const inv = 1 / size;

  const coarseGrid = 20;
  const fineGrid = 47;
  const poreGrid = 71;
  // Two extra scales: chips that fill the gaps between the big granules, and a fine
  // dust. Real agglomerate cork is a mix of granule sizes, not one honeycomb.
  const chipGrid = 89;
  const dustGrid = 149;

  for (let y = 0; y < size; y++) {
    const v = y * inv;
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      const coarse = worley(u, v, coarseGrid, 1);
      const fine = worley(u, v, fineGrid, 2);
      const pore = worley(u, v, poreGrid, 3);
      const chip = worley(u, v, chipGrid, 4);
      const dust = worley(u, v, dustGrid, 5);

      // Granule domes and the thin resin gaps between them. `d` is already divided
      // by the granule radius, so 0 is a centre and 1 is its nominal edge. The coarse
      // layer is the agglomerate chunk; the fine layer is the crumb inside it, and the
      // chip and dust layers are the small grit between them. Gaps stay narrow: a wide
      // honeycomb reads as a woven basket, not cork.
      const coarseDome = 1 - smooth(clamp01(coarse.d1 * 1.05));
      const fineDome = 1 - smooth(clamp01(fine.d1 * 1.1));
      const chipDome = 1 - smooth(clamp01(chip.d1 * 1.15));
      const dustDome = 1 - smooth(clamp01(dust.d1 * 1.25));
      const coarseGap = 1 - smooth(clamp01((coarse.d2 - coarse.d1) * 5.0));
      const fineGap = 1 - smooth(clamp01((fine.d2 - fine.d1) * 6.0));

      // Cork bark has long, thin fibres; two perpendicular periodic streaks avoid
      // the look of one flat noise field.
      const fibreH = valueNoise(u, v, 190, 23, 7) - 0.5;
      const fibreV = valueNoise(u, v, 21, 170, 9) - 0.5;
      const fibre = fibreH * 0.65 + fibreV * 0.35;

      // A sparse, irregular scatter of pits, not a regular polka-dot grid.
      const poreOn = hash(pore.id % poreGrid, Math.floor(pore.id / poreGrid), 31) > 0.66;
      const poreMask = poreOn ? 1 - smooth(clamp01(pore.d1 * 3.5)) : 0;
      const pit = poreMask * (0.4 + 0.6 * hash(pore.id, 3, 5));

      const h =
        0.46 * coarseDome +
        0.27 * fineDome +
        0.11 * chipDome +
        0.05 * dustDome +
        0.035 * fibre -
        0.10 * coarseGap -
        0.045 * fineGap -
        0.30 * pit;
      heights[y * size + x] = h;

      // Tone: per-granule tan variation, darker where the resin shows, darker still
      // in the pores. The chips and dust break up the granule tops so close-up cork
      // is not a field of smooth pebbles. The texture deliberately carries its own
      // warm colour; the shader only tints sea cork down.
      const tone = coarse.tone * 0.48 + fine.tone * 0.30 + chip.tone * 0.22;
      let light = 0.60 + 0.22 * tone + 0.05 * fibre + 0.05 * hash(x, y, 41);
      light += 0.13 * coarseDome + 0.08 * fineDome + 0.05 * chipDome + 0.04 * dustDome;
      light -= 0.28 * coarseGap + 0.12 * fineGap;
      light -= 0.30 * pit;
      // Grain of the cork dust itself: one texel of fine mineral speckle.
      light += 0.03 * (hash(x, y, 61) - 0.5);
      light = Math.max(0.12, Math.min(1, light));

      const r = light * 0.98 + 0.04 * tone;
      const g = light * 0.86 + 0.02 * tone;
      const b = light * 0.70;
      const i = (y * size + x) * 3;
      albedo[i] = Math.round(clamp01(r) * 255);
      albedo[i + 1] = Math.round(clamp01(g) * 255);
      albedo[i + 2] = Math.round(clamp01(b) * 255);
    }
  }

  // Blur the bump a touch before deriving the normal. The raw field is full of
  // single-texel pits that sparkle in motion; the granule-scale slopes survive.
  const smoothH = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) sum += heights[mod(y + j, size) * size + mod(x + i, size)];
      smoothH[y * size + x] = sum / 9;
    }
  }

  // Bump from the height field, wrapping at the tile edges so the normal is seamless.
  const at = (x: number, y: number): number => smoothH[mod(y, size) * size + mod(x, size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 4.2;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 4.2;
      const len = Math.hypot(-dx, -dy, 1);
      const i = (y * size + x) * 3;
      normal[i] = Math.round((-dx / len) * 0.5 * 255 + 127.5);
      normal[i + 1] = Math.round((-dy / len) * 0.5 * 255 + 127.5);
      normal[i + 2] = Math.round((1 / len) * 0.5 * 255 + 127.5);
    }
  }

  return { albedo, normal, size };
}

async function main(): Promise<void> {
  await mkdir(OUT, { recursive: true });
  const tile = corkTile();
  await sharp(Buffer.from(tile.albedo), {
    raw: { width: tile.size, height: tile.size, channels: 3 },
  })
    .webp({ quality: 88, effort: 6, smartSubsample: true })
    .toFile(`${OUT}/cork-albedo.webp`);
  await sharp(Buffer.from(tile.normal), {
    raw: { width: tile.size, height: tile.size, channels: 3 },
  })
    .webp({ quality: 92, effort: 6, smartSubsample: true })
    .toFile(`${OUT}/cork-normal.webp`);

  const files = ['cork-albedo.webp', 'cork-normal.webp'];
  const sizes: Record<string, number> = {};
  for (const file of files) sizes[file] = (await stat(`${OUT}/${file}`)).size;
  await writeFile(
    `${OUT}/cork.json`,
    JSON.stringify({ size: tile.size, files: sizes }, null, 2),
  );
  console.log(
    `cork tile ${tile.size}x${tile.size}: ${files
      .map((file) => `${file} ${(sizes[file] / 1024).toFixed(0)} KB`)
      .join(', ')}`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();
