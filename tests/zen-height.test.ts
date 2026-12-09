import { existsSync, readFileSync, statSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  H_MAX_M,
  H_MIN_M,
  decodeHeightPixels,
  decodeHeightValue,
  encodeHeightValue,
  heightAt,
  normalFromHeight,
  resampleElevation,
} from '../src/zen/height';
import { HEIGHT_H, HEIGHT_W, NORMAL_H, NORMAL_W } from '../src/zen/config';
import type { HeightField } from '../src/zen/height';

const fieldOf = (data: number[], width: number, height: number): HeightField => ({
  data: Float32Array.from(data),
  width,
  height,
});

describe('height value packing', () => {
  it('round-trips the range with 16-bit precision', () => {
    for (const h of [H_MIN_M, -9000, -100, 0, 100, 4000, 8848, H_MAX_M]) {
      const [hi, lo] = encodeHeightValue(h);
      expect(decodeHeightValue(hi, lo)).toBeCloseTo(h, 0);
    }
  });

  it('clamps values outside the range', () => {
    const [hi, lo] = encodeHeightValue(1e9);
    expect(decodeHeightValue(hi, lo)).toBe(H_MAX_M);
  });
});

describe('height sampling', () => {
  it('reads pixel centres north-up and row-major', () => {
    const f = fieldOf([0, 100, 200, 300, 400, 500, 600, 700], 4, 2);
    expect(heightAt(f, -135, 45)).toBeCloseTo(0, 5);
    expect(heightAt(f, -45, 45)).toBeCloseTo(100, 5);
    expect(heightAt(f, -135, -45)).toBeCloseTo(400, 5);
    expect(heightAt(f, 135, -45)).toBeCloseTo(700, 5);
  });

  it('wraps the antimeridian and clamps at the poles', () => {
    const f = fieldOf([0, 100, 200, 300, 400, 500, 600, 700], 4, 2);
    // 180 is half a pixel past the last centre, so it averages the seam columns
    expect(heightAt(f, 180, 45)).toBeCloseTo(150, 5);
    expect(heightAt(f, -180, 45)).toBeCloseTo(150, 5);
    expect(heightAt(f, 0, 89)).toBeCloseTo(150, 5);
    expect(heightAt(f, 0, -89)).toBeCloseTo(550, 5);
  });

  it('resamples an equal-angle source without mirroring or flipping', () => {
    // 4 x 2 source: lon centres -135,-45,45,135; lat centres -45,45.
    // A single peak at (45, 45) must stay at (45, 45) and nowhere else.
    const src = {
      values: Float32Array.from([0, 0, 0, 0, 0, 0, 8000, 0]),
      width: 4,
      height: 2,
      lon0: -135, // the source stores the coordinate of each sample, not a pixel corner
      lat0: -45,
      lonStep: 90,
      latStep: 90,
    };
    const out = resampleElevation(src, 16, 8);
    const peak = heightAt(out, 45, 45);
    expect(peak).toBeGreaterThan(6000);
    expect(heightAt(out, -135, 45)).toBeLessThan(100);
    expect(heightAt(out, 45, -45)).toBeLessThan(peak * 0.2);
    // A mirror in longitude would move the peak west; a latitude flip, south.
    expect(peak).toBeGreaterThan(heightAt(out, -45, 45) * 5);
    expect(peak).toBeGreaterThan(heightAt(out, 45, -45) * 5);
  });
});

describe('normal map from height', () => {
  it('is flat blue-white for a flat field', () => {
    const f = fieldOf(new Array(64).fill(100), 8, 8);
    const n = normalFromHeight(f, 30);
    expect(n.width).toBe(8);
    expect(n.height).toBe(8);
    for (let i = 0; i < 8 * 8; i++) {
      expect(n.data[i * 3]).toBe(128);
      expect(n.data[i * 3 + 1]).toBe(128);
      expect(n.data[i * 3 + 2]).toBe(255);
    }
  });

  it('tilts west on an east-facing slope and south on a north-facing slope', () => {
    const east = fieldOf(
      new Array(64).fill(0).map((_, i) => (i % 8) * 100_000),
      8,
      8,
    );
    const e = normalFromHeight(east, 1);
    expect(e.data[2 * 3]).toBeLessThan(128); // x negative -> west
    const north = fieldOf(
      new Array(64).fill(0).map((_, i) => (7 - Math.floor(i / 8)) * 100_000),
      8,
      8,
    );
    const n = normalFromHeight(north, 1);
    expect(n.data[2 * 3 + 1]).toBeLessThan(128); // y negative -> south
  });

  it('scales with the chosen relief exaggeration', () => {
    const f = fieldOf(
      new Array(64).fill(0).map((_, i) => (i % 8) * 1000),
      8,
      8,
    );
    const gentle = normalFromHeight(f, 10).data[2 * 3];
    const steep = normalFromHeight(f, 50).data[2 * 3];
    expect(steep).toBeLessThan(gentle);
  });
});

// The baked maps are part of the deliverable; these checks are the geographic
// orientation test: a mirrored or flipped bake cannot pass them.
const HEIGHT = 'public/zen/height.webp';
const hasAssets = existsSync(HEIGHT);

describe.skipIf(!hasAssets)('baked height map orientation', () => {
  let field: HeightField;

  it('has a compact 2k equirectangular shape', async () => {
    const { data, info } = await sharp(HEIGHT).raw().toBuffer({ resolveWithObject: true });
    expect(info.width).toBe(HEIGHT_W);
    expect(info.height).toBe(HEIGHT_H);
    expect(info.width / info.height).toBeCloseTo(2, 2);
    field = decodeHeightPixels(data, info.width, info.height, info.channels);
  });

  it('puts Everest, the Andes and the Himalaya high, and the deep trenches low', () => {
    // The sampled 5 arc-minute source averages peaks; these are deliberately loose.
    expect(heightAt(field, 86.925, 27.988)).toBeGreaterThan(5000); // Everest
    expect(heightAt(field, 84.0, 28.5)).toBeGreaterThan(4000); // Himalaya
    expect(heightAt(field, -70.0, -30.0)).toBeGreaterThan(3000); // Andes
    expect(heightAt(field, 142.2, 11.35)).toBeLessThan(-8000); // Mariana Trench
    expect(heightAt(field, -150.0, 0.0)).toBeLessThan(-3000); // central Pacific
  });

  it('is not mirrored in longitude or flipped in latitude', () => {
    expect(heightAt(field, -86.925, 27.988)).toBeLessThan(500); // Pacific, not Everest
    expect(heightAt(field, 86.925, -27.988)).toBeLessThan(500); // Indian Ocean
    expect(heightAt(field, -142.2, 11.35)).toBeGreaterThan(-8000); // not the Mariana Trench
  });

  it('lines up land and water with the country polygons in both hemispheres', () => {
    // Inside Italy, then the Tyrrhenian Sea beyond its coast.
    expect(heightAt(field, 12.5, 42.5)).toBeGreaterThan(0);
    expect(heightAt(field, 12.0, 39.5)).toBeLessThan(0);
    // Japan, then the Sea of Japan.
    expect(heightAt(field, 138.0, 36.0)).toBeGreaterThan(0);
    expect(heightAt(field, 135.0, 40.0)).toBeLessThan(0);
    // South America, then the South Atlantic.
    expect(heightAt(field, -60.0, -10.0)).toBeGreaterThan(0);
    expect(heightAt(field, -30.0, -10.0)).toBeLessThan(0);
    // Across the antimeridian: Kamchatka/Chukotka is land, the Bering Sea is water.
    expect(heightAt(field, 170.0, 65.0)).toBeGreaterThan(0);
    expect(heightAt(field, -170.0, 65.0)).toBeLessThan(0);
    // The seam itself is continuous.
    expect(heightAt(field, 180, 0)).toBeCloseTo(heightAt(field, -180, 0), 0);
  });

  it('ships a normal map with more shading detail than the height map', async () => {
    const { data, info } = await sharp('public/zen/normal.webp').raw().toBuffer({
      resolveWithObject: true,
    });
    expect(info.width).toBe(NORMAL_W);
    expect(info.height).toBe(NORMAL_H);
    expect(info.width).toBeGreaterThan(field.width);
    expect(info.height).toBeGreaterThan(field.height);
    expect(data.length).toBeGreaterThan(0);
  });

  it('keeps the whole Zen texture download under 6 MB', () => {
    const files = ['height.webp', 'normal.webp', 'paint.webp'];
    const total = files.reduce((sum, name) => sum + statSync(`public/zen/${name}`).size, 0);
    expect(total).toBeLessThanOrEqual(6_000_000);
  });
});

describe('artifacts', () => {
  it('ships the painterly Blue Marble', async () => {
    const paint = readFileSync('public/zen/paint.webp');
    expect(paint.length).toBeGreaterThan(100_000);
  });

  it('has no water-blue texels left in the painterly bake', async () => {
    const { data, info } = await sharp('public/zen/paint.webp').raw().toBuffer({
      resolveWithObject: true,
    });
    let blue = 0;
    for (let i = 0; i < info.width * info.height; i++) {
      const r = data[i * 3];
      const g = data[i * 3 + 1];
      const b = data[i * 3 + 2];
      if (b > r + 8 && b > g) blue++;
    }
    // Sea has no place in this texture: it is only sampled inside a painted
    // country, and a blue texel there would be a coastal fringe.
    expect(blue / (info.width * info.height)).toBeLessThan(0.00005);
  });
});
