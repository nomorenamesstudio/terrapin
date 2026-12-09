import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FOV_DEG } from '../src/globe/controls';
import { visibleCapAngle } from '../src/zen/camera';
import { ZEN_MIN_ZOOM } from '../src/zen/config';
import type { WorldData } from '../src/types';

const world: WorldData = JSON.parse(
  readFileSync(new URL('../public/data/world.json', import.meta.url), 'utf8'),
);
const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const PHONE_W = 390;
const PHONE_H = 844;

// The visible arc at the left/right edge of the portrait phone screen.
const visibleWidthDeg = (zoom: number): number => {
  const aspect = PHONE_W / PHONE_H;
  const fovH = 2 * Math.atan(Math.tan((FOV_DEG / 2) * DEG) * aspect) * RAD;
  return 2 * visibleCapAngle(1 + zoom, fovH) * RAD;
};

const bboxWidthDeg = (code: string, enlarged: boolean): number => {
  const list = enlarged ? world.enlargedMicrostates : world.countries;
  const country = list.find((c) => c.code === code)!;
  let minX = 180;
  let minY = 90;
  let maxX = -180;
  let maxY = -90;
  for (const poly of country.polygons)
    for (const ring of poly)
      for (const [x, y] of ring) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
  return (maxX - minX) * Math.cos((((minY + maxY) / 2) * Math.PI) / 180);
};

const onScreenPx = (code: string, heightDeg: number): number =>
  (bboxWidthDeg(code, true) / heightDeg) * PHONE_W;

describe('Zen closest zoom', () => {
  it('stays close but wide enough that relief still reads', () => {
    const width = visibleWidthDeg(ZEN_MIN_ZOOM);
    // ~3 degrees across: a mountain range is a range, not one giant cork pore.
    expect(width).toBeGreaterThan(2.5);
    expect(width).toBeLessThan(4.5);
  });

  it('keeps the enlarged Vatican and Monaco hittable on a phone', () => {
    const width = visibleWidthDeg(ZEN_MIN_ZOOM);
    // Enlarged variants, not the true-size dots.
    expect(onScreenPx('VA', width)).toBeGreaterThanOrEqual(26);
    expect(onScreenPx('MC', width)).toBeGreaterThanOrEqual(34);
  });
});
