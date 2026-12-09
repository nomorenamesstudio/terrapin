import { describe, expect, it } from 'vitest';
import { dilateLand, kuwahara } from '../scripts/build-zen.ts';

describe('coastal paint dilation', () => {
  it('bleeds land colour into the sea so a painted coast has no blue fringe', () => {
    const w = 9;
    const h = 9;
    const rgb = new Uint8Array(w * h * 3);
    const land = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      rgb[i * 3] = 20;
      rgb[i * 3 + 1] = 60;
      rgb[i * 3 + 2] = 160; // sea blue
    }
    for (let y = 3; y <= 5; y++)
      for (let x = 3; x <= 5; x++) {
        land[y * w + x] = 1;
        const i = (y * w + x) * 3;
        rgb[i] = 200;
        rgb[i + 1] = 140;
        rgb[i + 2] = 60;
      }
    dilateLand(rgb, land, w, h, 3);
    // One pixel outside the island is now land-coloured, not blue.
    const near = (4 * w + 6) * 3;
    expect(rgb[near]).toBeGreaterThan(150);
    expect(rgb[near + 2]).toBeLessThan(120);
    // Far out in the sea the original blue survives.
    const far = (8 * w + 8) * 3;
    expect(rgb[far + 2]).toBeGreaterThan(120);
  });
});

describe('Kuwahara paint filter', () => {
  it('keeps a hard edge instead of blurring it into grey', () => {
    const w = 8;
    const h = 8;
    const src = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = x < w / 2 ? 20 : 235;
        const i = (y * w + x) * 3;
        src[i] = src[i + 1] = src[i + 2] = v;
      }
    const out = kuwahara(src, w, h, 2);
    // One pixel each side of the edge: each keeps its own side's colour.
    expect(out[(3 * w + 3) * 3]).toBeLessThan(60);
    expect(out[(3 * w + 4) * 3]).toBeGreaterThan(190);
  });
});
