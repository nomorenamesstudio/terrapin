import { existsSync, statSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

const PLAYABLE =
  'AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA'.split(
    ' ',
  );
const LOADER = 'public/loader';

const size = (path: string): number => statSync(path).size;
const meta = (path: string) => sharp(path).metadata();

// The visible cloth in the first sprite frame (the frame has transparent margins so
// the wave never clips it): its aspect is the flag art's aspect.
async function clothAspect(path: string): Promise<number> {
  const { data, info } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const frameW = info.width / 12;
  let minX = frameW;
  let maxX = 0;
  let minY = info.height;
  let maxY = 0;
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < frameW; x++)
      if (data[(y * info.width + x) * 4 + 3] > 16) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
  return (maxX - minX + 1) / (maxY - minY + 1);
}

describe('loader images', () => {
  it('ships a low-poly globe sheet and one faceted sprite per playable flag', async () => {
    expect(existsSync(`${LOADER}/globe-tilt.webp`)).toBe(true);
    for (const code of PLAYABLE) {
      const file = `${LOADER}/flags/${code.toLowerCase()}.webp`;
      expect(existsSync(file), code).toBe(true);
      expect((await meta(file)).format, code).toBe('webp');
    }
    expect((await meta(`${LOADER}/globe-tilt.webp`)).format).toBe('webp');
  });

  it('keeps one visit of loader images under 420 KB', () => {
    const biggestFlag = Math.max(
      ...PLAYABLE.map((code) => size(`${LOADER}/flags/${code.toLowerCase()}.webp`)),
    );
    expect(size(`${LOADER}/globe-tilt.webp`) + biggestFlag).toBeLessThan(420 * 1024);
  });

  it('keeps CH and VA square and the others 4:3', async () => {
    for (const code of PLAYABLE) {
      const aspect = await clothAspect(`${LOADER}/flags/${code.toLowerCase()}.webp`);
      if (code === 'CH' || code === 'VA') {
        expect(aspect, code).toBeGreaterThan(0.85);
        expect(aspect, code).toBeLessThan(1.1);
      } else {
        expect(aspect, code).toBeGreaterThan(1.15);
        expect(aspect, code).toBeLessThan(1.5);
      }
    }
  });
});
