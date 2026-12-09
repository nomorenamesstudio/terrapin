import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  CLOTH_H,
  CLOTH_PAD,
  PIN_H,
  clothShade,
  renderCloth,
  woodHalfWidth,
  type Raster,
} from '../src/globe/pinart';
import { REGION_CODES } from '../src/regions';

const rasterOf = async (code: string): Promise<Raster> => {
  const square = code === 'CH' || code === 'VA';
  const width = square ? 192 : 256;
  const { data, info } = await sharp(readFileSync(`public/flags/${code.toLowerCase()}.svg`))
    .resize(width, 192, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(data), width: info.width, height: info.height };
};

// Alpha-weighted mean colour, so the transparent outside of a flag is ignored.
const meanColour = (raster: Raster): [number, number, number] => {
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;
  for (let i = 0; i < raster.data.length; i += 4) {
    const w = raster.data[i + 3] / 255;
    r += raster.data[i] * w;
    g += raster.data[i + 1] * w;
    b += raster.data[i + 2] * w;
    a += w;
  }
  return [r / a, g / a, b / a];
};

const distance = (a: [number, number, number], b: [number, number, number]): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const render = async (code: string): Promise<Raster> => {
  const src = await rasterOf(code);
  const w = Math.round((CLOTH_H * src.width) / src.height);
  const res = 3;
  return renderCloth(src, w * res, (CLOTH_H + CLOTH_PAD) * res, CLOTH_H * res);
};

describe('toothpick wood', () => {
  it('taper from a round shaft down to a really sharp point', () => {
    expect(woodHalfWidth(0)).toBeGreaterThan(2);
    expect(woodHalfWidth(80)).toBeLessThan(woodHalfWidth(0) * 0.85);
    // the cone occupies the last stretch of the pick
    expect(woodHalfWidth(PIN_H - 12)).toBeLessThan(0.85);
    expect(woodHalfWidth(PIN_H)).toBeLessThanOrEqual(0.01);
    for (let y = 90; y < PIN_H; y += 2)
      expect(woodHalfWidth(y + 2), `y=${y}`).toBeLessThanOrEqual(woodHalfWidth(y) + 0.001);
    // still visible as a point at planted size instead of vanishing early
    expect(woodHalfWidth(PIN_H - 4)).toBeGreaterThan(0.15);
  });
});

describe('cloth shading', () => {
  it('only modulates brightness gently and does not tint the whole flag', () => {
    let sum = 0;
    let max = 0;
    const N = 160;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const s = clothShade((i + 0.5) / N, (j + 0.5) / N);
        sum += s;
        max = Math.max(max, Math.abs(s));
      }
    const mean = sum / (N * N);
    expect(Math.abs(mean)).toBeLessThan(0.01); // no overall brightening or darkening
    expect(max).toBeLessThan(0.12); // folds and weave read, colours stay true
  });

  it('leaves every flag average colour within a small distance of its source SVG', async () => {
    // Every playable flag, so identity pairs are covered: Chad/Romania differ one blue,
    // Ireland and Ivory Coast mirror each other, Indonesia and Monaco are red/white.
    for (const code of REGION_CODES.world) {
      const src = await rasterOf(code);
      const out = await render(code);
      const d = distance(meanColour(src), meanColour(out));
      expect(d, `${code} mean colour drift ${d.toFixed(2)}`).toBeLessThan(4);
    }
  }, 30_000);

  it('renders the flag cloth with transparent padding above the wave', async () => {
    const out = await render('RO');
    // The top-left corner is above the top edge of the cloth: nothing may draw there.
    expect(out.data[3]).toBe(0);
    // Deep inside the cloth is opaque.
    const x = Math.floor(out.width / 2);
    const y = Math.floor(out.height / 2);
    expect(out.data[(y * out.width + x) * 4 + 3]).toBeGreaterThan(240);
  });
});
