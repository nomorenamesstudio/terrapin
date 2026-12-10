import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { poleOffset } from '../scripts/build-loader.ts';

const SIZE = 160;
const CENTRE = SIZE / 2;
const SHOWN = 150;
const html = readFileSync('index.html', 'utf8');

type Frame = { dx: number; dy: number; n: number };

// Per frame, the centroid of the white ice cap relative to the frame centre.
async function iceCentroids(): Promise<Frame[]> {
  const { data, info } = await sharp('public/loader/globe-tilt.webp')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const frames: Frame[] = [];
  for (let i = 0; i < 64; i++) {
    const x0 = (i % 8) * SIZE;
    const y0 = Math.floor(i / 8) * SIZE;
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const o = ((y0 + y) * info.width + (x0 + x)) * 4;
        const r = data[o];
        const g = data[o + 1];
        const b = data[o + 2];
        const a = data[o + 3];
        // Ice is the only bright, near-neutral fill; sea, land and sand all carry hue.
        if (a > 200 && Math.min(r, g, b) > 150 && Math.max(r, g, b) - Math.min(r, g, b) < 25) {
          sx += x;
          sy += y;
          n++;
        }
      }
    expect(n, `ice pixels in frame ${i}`).toBeGreaterThan(100);
    frames.push({ dx: sx / n - CENTRE, dy: sy / n - CENTRE, n });
  }
  return frames;
}

describe('loader globe tilt', () => {
  it('bakes the 23.4 degree roll into every frame: the ice cap sits off-centre', async () => {
    const pole = poleOffset(SIZE);
    expect(pole.x).toBeLessThan(-25); // R * sin(23.4 deg) to the left
    for (const [i, f] of (await iceCentroids()).entries()) {
      expect(f.dx, `frame ${i} ice centroid x`).toBeLessThan(-20);
      expect(Math.abs(f.dx - pole.x), `frame ${i} ice centroid vs pole x`).toBeLessThan(6);
      expect(Math.abs(f.dy - pole.y), `frame ${i} ice centroid vs pole y`).toBeLessThan(8);
    }
  });

  it('anchors the leaning pick and cloth on the tilted pole', () => {
    const pole = poleOffset(SHOWN);
    const anchor = (name: string): number => {
      const match = html.match(new RegExp(`--${name}:\\s*(-?[\\d.]+)px`));
      expect(match, `--${name}`).not.toBeNull();
      return Number(match![1]);
    };
    expect(anchor('pole-x')).toBeCloseTo(SHOWN / 2 + pole.x, 1);
    expect(anchor('pole-y')).toBeCloseTo(SHOWN / 2 + pole.y, 1);
    // The stick is stuck in the pole, so it leans with the axis: the group sits on the pole
    // and turns 23.4 deg to the left about its base.
    expect(html).toMatch(/\.pole\s*\{[^}]*left:\s*var\(--pole-x\)[^}]*top:\s*var\(--pole-y\)/s);
    expect(html).toMatch(/\.pole\s*\{[^}]*transform:\s*rotate\(-23\.4deg\)[^}]*transform-origin:\s*0 0/s);
  });
});
