import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { expect, test, type Page } from '@playwright/test';
import { countryAt } from '../src/data/hitTest';
import type { LonLat, WorldData } from '../src/types';

const world: WorldData = JSON.parse(readFileSync('public/data/world.json', 'utf8'));

// The loader's globe is the reference: every facet is flat-shaded with gentle colour
// variation on both land and sea, plus sand and ice bands. A flat single-colour globe,
// or the old fine-mesh shading stripes, must fail these checks.
async function patchStats(
  page: Page,
  lon: number,
  lat: number,
  zoom: number,
  box = { left: 145, top: 372, width: 100, height: 100 },
): Promise<{ stdev: number; unique: number; sand: number; ice: number }> {
  await page.evaluate(
    ([lo, la, z]) => window.__terrapin.setView({ lon: lo, lat: la, zoom: z }),
    [lon, lat, zoom],
  );
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  const png = Buffer.from(
    (await page.evaluate(() => window.__terrapin.snapshot())).split(',')[1],
    'base64',
  );
  const { data, info } = await sharp(png)
    .extract({ left: box.left, top: box.top, width: box.width, height: box.height })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const lum: number[] = [];
  const unique = new Set<number>();
  let sand = 0;
  let ice = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    lum.push(0.2126 * r + 0.7152 * g + 0.0722 * b);
    unique.add(((r >> 1) << 14) | ((g >> 1) << 7) | (b >> 1));
    if (r > g + 10 && g > b + 8 && r > 120) sand++;
    if (r > 190 && g > 190 && b > 185 && Math.abs(r - b) < 35) ice++;
  }
  const mean = lum.reduce((a, b) => a + b, 0) / lum.length;
  const stdev = Math.sqrt(lum.reduce((a, b) => a + (b - mean) ** 2, 0) / lum.length);
  return { stdev, unique: unique.size, sand: sand / lum.length, ice: ice / lum.length };
}

type CoastSample = { lon: number; lat: number; land: boolean };

// Land and sea points a short step either side of real coastlines. The hit test is
// the truth: the render must agree with it on both sides of each coast.
function nearCoastSamples(): CoastSample[] {
  const out: CoastSample[] = [];
  const directions: [number, number][] = Array.from({ length: 16 }, (_, i) => [
    Math.cos((i / 16) * 2 * Math.PI),
    Math.sin((i / 16) * 2 * Math.PI),
  ]);
  // A sample must be clearly on one side, not a sub-pixel lie on the coast: every
  // point within 0.3 degrees has to agree with it. At the Hard opening zoom that is
  // several rendered pixels of clearance.
  const clear = (p: LonLat, land: boolean): boolean =>
    directions.every(([dx, dy]) => {
      for (const r of [0.2, 0.3]) {
        const q: LonLat = [p[0] + dx * r, p[1] + dy * r];
        if ((countryAt(world, q) !== null) !== land) return false;
      }
      return true;
    });
  for (const code of ['GR', 'NO', 'GB', 'IS', 'GL', 'JP', 'CL', 'NZ', 'IT']) {
    const country = world.countries.find((c) => c.code === code);
    if (!country) continue;
    let land: CoastSample | null = null;
    let sea: CoastSample | null = null;
    for (const poly of country.polygons) {
      const ring = poly[0];
      const step = Math.max(1, Math.floor(ring.length / 20));
      for (let i = 0; i < ring.length - 1 && (!land || !sea); i += step) {
        const [lon, lat] = ring[i];
        for (const radius of [0.6, 1.0, 1.6]) {
          for (const [dx, dy] of directions) {
            const p: LonLat = [lon + dx * radius, lat + dy * radius];
            if (p[0] < -180 || p[0] > 180 || p[1] < -90 || p[1] > 90) continue;
            const isLand = countryAt(world, p) !== null;
            if (isLand && !land && clear(p, true)) land = { lon: p[0], lat: p[1], land: true };
            if (!isLand && !sea && clear(p, false)) sea = { lon: p[0], lat: p[1], land: false };
            if (land && sea) break;
          }
          if (land && sea) break;
        }
      }
      if (land && sea) break;
    }
    if (land) out.push(land);
    if (sea) out.push(sea);
  }
  // High-latitude ocean next to Greenland: sea ice must not read as land.
  for (const [lon, lat] of [[-20, 80], [-12, 79], [-30, 78], [-5, 81], [-40, 79]] as const) {
    const p: LonLat = [lon, lat];
    if (!countryAt(world, p) && clear(p, false)) out.push({ lon, lat, land: false });
  }
  return out;
}

async function centreColour(page: Page, lon: number, lat: number): Promise<[number, number, number]> {
  await page.evaluate(
    ([lo, la]) => window.__terrapin.setView({ lon: lo, lat: la, zoom: 1.5 }),
    [lon, lat],
  );
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  const png = Buffer.from(
    (await page.evaluate(() => window.__terrapin.snapshot())).split(',')[1],
    'base64',
  );
  const image = sharp(png);
  const meta = await image.metadata();
  const { data } = await image
    .extract({
      left: Math.floor((meta.width ?? 390) / 2),
      top: Math.floor((meta.height ?? 844) / 2),
      width: 1,
      height: 1,
    })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return [data[0], data[1], data[2]];
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('terrapin.theme', 'dark');
    localStorage.setItem('terrapin.globeStyle', 'lowpoly');
    (window as unknown as Record<string, unknown>).__terrapinCountMs = 0;
  });
});

test('Low-poly has visible facets on land and sea, sand and ice, and reads when zoomed in', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?level=easy&region=world');
  await expect(page.locator('#loader')).toHaveCount(0);
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('#start-screen')!.hidden = true;
  });

  const sea = await patchStats(page, -30, 35, 1.5);
  console.log(`low-poly sea: stdev ${sea.stdev.toFixed(1)}, ${sea.unique} colours`);
  expect(sea.stdev).toBeGreaterThan(8);
  expect(sea.unique).toBeGreaterThan(40);

  const land = await patchStats(page, 8, 47, 0.03);
  console.log(`low-poly zoomed land: stdev ${land.stdev.toFixed(1)}, ${land.unique} colours`);
  expect(land.stdev).toBeGreaterThan(4);
  expect(land.unique).toBeGreaterThan(15);

  const desert = await patchStats(page, 10, 23, 1.0);
  console.log(`low-poly desert: ${(desert.sand * 100).toFixed(0)}% sand-coloured pixels`);
  expect(desert.sand).toBeGreaterThan(0.08);

  // Ice lives on playable Arctic land, so sample Canada's Arctic islands; the ocean
  // beside them must stay sea (the coast test below checks that).
  const arctic = await patchStats(page, -105, 76, 1.2);
  console.log(`low-poly ice: ${(arctic.ice * 100).toFixed(0)}% ice-coloured pixels`);
  expect(arctic.ice).toBeGreaterThan(0.08);
});

test('on Hard, low-poly land and sea near coasts agree with countryAt', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?level=hard&region=world');
  await expect(page.locator('#loader')).toHaveCount(0);
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('#start-screen')!.hidden = true;
  });

  const samples = nearCoastSamples();
  const landCount = samples.filter((s) => s.land).length;
  const seaCount = samples.length - landCount;
  console.log(`low-poly coast samples: ${landCount} land, ${seaCount} sea`);
  expect(landCount).toBeGreaterThan(5);
  expect(seaCount).toBeGreaterThan(5);

  for (const sample of samples) {
    const [r, g, b] = await centreColour(page, sample.lon, sample.lat);
    // LOW_SEA is blue; every land family (green, sand, ice, grey) keeps blue at or
    // below green. A white sea-ice pixel is not sea by this test, exactly the bug.
    const isSea = b > g + 8 && b > r + 20;
    expect(
      isSea,
      `${sample.lon.toFixed(2)},${sample.lat.toFixed(2)} is ${
        sample.land ? 'land' : 'sea'
      } but rendered rgb(${r},${g},${b})`,
    ).toBe(!sample.land);
  }
});
