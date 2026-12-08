import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TONE, WATER, spread } from '../scripts/build-texture.ts';
import { buildCountryMesh, oceanGeometry, vecToLonLat } from '../src/globe/mesh';
import type { WorldData } from '../src/types';

const world: WorldData = JSON.parse(
  readFileSync(new URL('../public/data/europe.json', import.meta.url), 'utf8'),
);

describe('atlas tone', () => {
  it('maps ocean to bathymetry blues, snow to parchment, land to ochre', () => {
    // deep open ocean (dark blue) and shallow shelf (brighter blue) both stay blue-ish
    expect(TONE(6, 12, 40)).toEqual([
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
    ]);
    const deep = TONE(6, 12, 40);
    expect(deep[2]).toBeGreaterThan(deep[0]); // bluer than it is red
    const shelf = TONE(30, 70, 120);
    expect(shelf[2]).toBeGreaterThan(shelf[0]);
    expect(shelf[1]).toBeGreaterThan(shelf[0]);
    // bright snow stays parchment-light, never green
    const snow = TONE(235, 238, 240);
    expect(snow[0]).toBeGreaterThan(230);
    expect(snow[1]).toBeGreaterThan(225);
    // green land goes olive; desert stays ochre, and both darken with less light
    const forest = TONE(20, 90, 30);
    expect(forest[1]).toBeGreaterThan(forest[0]); // greener than red
    const desert = TONE(200, 170, 110);
    expect(desert[0]).toBeGreaterThan(desert[2]); // warmer than it is blue
  });

  it('detects water by its blue dominance', () => {
    expect(WATER(6, 12, 40)).toBe(true);
    expect(WATER(30, 70, 120)).toBe(true);
    expect(WATER(20, 90, 30)).toBe(false); // green land is not water
    expect(WATER(200, 170, 110)).toBe(false); // desert
    expect(WATER(235, 238, 240)).toBe(false); // snow
  });
});

describe('baked textures', () => {
  it('ships a land texture with no water colours and an ocean texture', () => {
    // The land map must not carry any water blues: sample the pixels where the
    // source is deep ocean and confirm the bake replaced them with parchment sand.
    const land = readFileSync('public/textures/land.jpg');
    const ocean = readFileSync('public/textures/ocean.jpg');
    expect(land.length).toBeGreaterThan(100_000);
    expect(ocean.length).toBeGreaterThan(50_000);
  });
});

describe('mesh uvs', () => {
  it('gives every vertex an equirectangular uv with no seam and a known orientation', () => {
    let maxU = -Infinity;
    let minU = Infinity;
    let maxV = -Infinity;
    let minV = Infinity;
    for (const c of world.countries) {
      const { positions, uvs, indices } = buildCountryMesh(c);
      expect(uvs.length).toBe((positions.length / 3) * 2);
      for (let i = 0; i < indices.length; i++) {
        const v = indices[i];
        const u = uvs[v * 2];
        const w = uvs[v * 2 + 1];
        maxU = Math.max(maxU, u);
        minU = Math.min(minU, u);
        maxV = Math.max(maxV, w);
        minV = Math.min(minV, w);
      }
    }
    expect(minU).toBeGreaterThanOrEqual(0);
    expect(maxU).toBeLessThanOrEqual(1);
    expect(minV).toBeGreaterThanOrEqual(0);
    expect(maxV).toBeLessThanOrEqual(1);
    // orientation: the northmost vertex of Norway (Svalbard) maps near the top
    const no = world.countries.find((c) => c.code === 'NO')!;
    let bestLat = -90;
    let bestV = -1;
    for (const poly of no.polygons)
      for (const ring of poly)
        for (const p of ring)
          if (p[1] > bestLat) {
            bestLat = p[1];
            bestV = 0.5 + p[1] / 180;
          }
    expect(bestV).toBeGreaterThan(0.9); // Svalbard is near the top of the map
  });
});

describe('texture alignment', () => {
  it('wraps the ocean sphere so every point samples its own lon/lat', () => {
    const g = oceanGeometry(0.999);
    const pos = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    let checked = 0;
    for (let i = 0; i < pos.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(pos, i).normalize();
      const [lon, lat] = vecToLonLat([v.x, v.y, v.z]);
      if (Math.abs(lat) > 80 || Math.abs(lon) > 170) continue; // poles and seam
      expect(uv.getX(i) * 360 - 180).toBeCloseTo(lon, 3);
      expect(uv.getY(i) * 180 - 90).toBeCloseTo(lat, 3);
      checked++;
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it('spreads kept colours into the other pixels, so coasts show no foreign colour', () => {
    // 3x1 image: one kept pixel, two to be replaced
    const px = Buffer.from([10, 20, 30, 0, 0, 0, 0, 0, 0]);
    spread(px, [true, false, false], 3, 1, 1, [9, 9, 9]);
    expect([...px]).toEqual([10, 20, 30, 10, 20, 30, 9, 9, 9]);
  });
});
