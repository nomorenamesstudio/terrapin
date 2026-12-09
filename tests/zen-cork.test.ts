import { existsSync, statSync } from 'node:fs';
import sharp from 'sharp';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createZenMaterials } from '../src/zen/cork';

const ALBEDO = 'public/zen/cork-albedo.webp';
const NORMAL = 'public/zen/cork-normal.webp';
const hasCork = existsSync(ALBEDO) && existsSync(NORMAL);

type Raw = { data: Buffer; width: number; height: number; channels: number };

const raw = async (path: string): Promise<Raw> => {
  const { data, info } = await sharp(path).raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
};

const pixel = (img: Raw, x: number, y: number): number[] => {
  const i = (y * img.width + x) * img.channels;
  return Array.from(img.data.subarray(i, i + img.channels)).slice(0, 3);
};

const meanAbs = (a: number[], b: number[]): number =>
  a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length;

/** The wrap edge must look like every other adjacent pair, or the globe tiles show. */
const seamRatio = (img: Raw, axis: 'x' | 'y'): { seam: number; interior: number } => {
  const across = axis === 'x' ? img.width : img.height;
  const along = axis === 'x' ? img.height : img.width;
  const at = (i: number, j: number): number[] =>
    axis === 'x' ? pixel(img, i, j) : pixel(img, j, i);
  let seam = 0;
  let interior = 0;
  let pairs = 0;
  for (let j = 0; j < along; j++) {
    seam += meanAbs(at(0, j), at(across - 1, j));
    for (let i = 0; i < across - 1; i++) {
      interior += meanAbs(at(i, j), at(i + 1, j));
      pairs++;
    }
  }
  return { seam: seam / along, interior: interior / pairs };
};

const luminance = (img: Raw): number[] => {
  const out: number[] = [];
  for (let i = 0; i < img.width * img.height; i++) {
    const p = i * img.channels;
    out.push(0.2126 * img.data[p] + 0.7152 * img.data[p + 1] + 0.0722 * img.data[p + 2]);
  }
  return out;
};

const stdev = (values: number[]): number => {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
};

describe.skipIf(!hasCork)('baked cork tiles', () => {
  it('ships an albedo and a normal tile at a phone-friendly size', async () => {
    const albedo = await raw(ALBEDO);
    const normal = await raw(NORMAL);
    expect(albedo.width).toBe(albedo.height);
    expect(albedo.width).toBeGreaterThanOrEqual(512);
    expect(albedo.width).toBeLessThanOrEqual(1024);
    expect(normal.width).toBe(albedo.width);
    expect(normal.height).toBe(albedo.height);
  });

  it('wraps seamlessly in both directions, on colour and on bump', async () => {
    for (const path of [ALBEDO, NORMAL]) {
      const img = await raw(path);
      for (const axis of ['x', 'y'] as const) {
        const { seam, interior } = seamRatio(img, axis);
        // A seam pixel pair must be no stranger than a normal neighbouring pair.
        expect(seam, `${path} ${axis} seam ${seam.toFixed(1)} vs ${interior.toFixed(1)}`).toBeLessThanOrEqual(
          interior * 1.7 + 2,
        );
      }
    }
  });

  it('has real granule tone variation, not one flat tan', async () => {
    const albedo = await raw(ALBEDO);
    const lum = luminance(albedo);
    expect(stdev(lum)).toBeGreaterThan(12);
    const buckets = new Set(lum.map((v) => Math.round(v / 12)));
    expect(buckets.size).toBeGreaterThanOrEqual(6);
  });

  it('keeps fine dust and dark resin between the granules', async () => {
    const albedo = await raw(ALBEDO);
    const lum = luminance(albedo);
    // Fine crumbs and fibres between the big granules: high frequency energy no
    // single-scale granule field has.
    let edge = 0;
    for (let y = 0; y < albedo.height; y++) {
      for (let x = 0; x < albedo.width - 1; x++) {
        const i = (y * albedo.width + x) * albedo.channels;
        edge +=
          Math.abs(albedo.data[i] - albedo.data[i + albedo.channels]) +
          Math.abs(albedo.data[i + 1] - albedo.data[i + albedo.channels + 1]) +
          Math.abs(albedo.data[i + 2] - albedo.data[i + albedo.channels + 2]);
      }
    }
    expect(edge / (lum.length * 3)).toBeGreaterThan(6);
    // Resin in the gaps must stay darker than the granule tops, or close-up cork
    // reads as smooth putty.
    const dark = lum.filter((value) => value < 90).length / lum.length;
    expect(dark).toBeGreaterThanOrEqual(0.04);
    expect(dark).toBeLessThan(0.3);
  });

  it('bakes a bump normal that is mostly outward and visibly varied', async () => {
    const normal = await raw(NORMAL);
    const zs: number[] = [];
    let variation = 0;
    for (let i = 0; i < normal.width * normal.height; i++) {
      const p = i * normal.channels;
      zs.push(normal.data[p + 2]);
      variation += Math.abs(normal.data[p] - 128) + Math.abs(normal.data[p + 1] - 128);
    }
    const meanZ = zs.reduce((a, b) => a + b, 0) / zs.length;
    expect(meanZ).toBeGreaterThan(170);
    expect(variation / (normal.width * normal.height)).toBeGreaterThan(1);
  });
});

describe('zen cork material', () => {
  const material = (): ReturnType<typeof createZenMaterials> => {
    const texture = (): THREE.Texture => new THREE.Texture();
    return createZenMaterials(
      texture(),
      texture(),
      texture(),
      texture(),
      512,
      texture(),
      texture(),
      texture(),
    );
  };
  const luminance = (colour: THREE.Color): number =>
    0.2126 * colour.r + 0.7152 * colour.g + 0.0722 * colour.b;

  it('dyes sea cork calm blue, deeper in deep water than on the shelf', () => {
    const { cork } = material();
    const value = (name: string): THREE.Color => {
      const uniform = cork.uniforms[name];
      expect(uniform, name).toBeDefined();
      return uniform.value as THREE.Color;
    };
    const land = value('uCorkLand');
    const shallow = value('uCorkSeaShallow');
    const deep = value('uCorkSeaDeep');
    // Both sea tones must genuinely be blue, not the old grey/brown board.
    for (const sea of [shallow, deep]) {
      expect(sea.b).toBeGreaterThan(sea.r * 1.35);
      expect(sea.b).toBeGreaterThan(sea.g);
    }
    // Deep ocean is darker than the shelf, so bathymetry still reads.
    expect(luminance(deep)).toBeLessThan(luminance(shallow));
    // Land stays natural warm cork, and the sea still contrasts with it.
    expect(land.r).toBeGreaterThan(land.b);
    expect(luminance(deep)).toBeLessThan(luminance(land) * 0.55);
    expect(luminance(shallow)).toBeLessThan(luminance(land));
  });

  it('keeps the carved facets gentle enough to shade like cork, not a glitch', () => {
    const { cork } = material();
    const value = (name: string): number => {
      const uniform = cork.uniforms[name];
      expect(uniform, name).toBeDefined();
      return uniform.value as number;
    };
    // Only part of the raw displacement normal survives, so no mountain face can
    // turn fully away from the raking sun and go black.
    expect(value('uFacetTilt')).toBeGreaterThanOrEqual(0.35);
    expect(value('uFacetTilt')).toBeLessThanOrEqual(0.65);
    expect(value('uFacetMix')).toBeGreaterThan(0);
    expect(value('uFacetMix')).toBeLessThanOrEqual(0.35);
    expect(value('uValleyAO')).toBeGreaterThanOrEqual(0.75);
    expect(value('uValleyAO')).toBeLessThan(1);
    expect(value('uSeaGrey')).toBeGreaterThan(0);
    expect(value('uSeaGrey')).toBeLessThan(0.7);
  });
});

describe('zen download budget', () => {
  it('keeps the whole Zen download, cork tiles included, under 6 MB', () => {
    const files = ['height.webp', 'normal.webp', 'paint.webp', 'cork-albedo.webp', 'cork-normal.webp'];
    let total = 0;
    for (const name of files) {
      const path = `public/zen/${name}`;
      expect(existsSync(path), `${path} is missing`).toBe(true);
      total += statSync(path).size;
    }
    expect(total).toBeLessThanOrEqual(6_000_000);
  });
});
