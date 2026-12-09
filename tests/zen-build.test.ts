import { describe, expect, it } from 'vitest';
import { kuwahara } from '../scripts/build-zen.ts';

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
