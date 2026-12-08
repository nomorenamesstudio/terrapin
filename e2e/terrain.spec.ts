import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';

// The painted terrain is the whole point of the land fill: a few known points must
// pick up the land.jpg colour at their longitude/latitude. A flipped or untextured
// upload returns the map's flat olive ocean background everywhere instead.
const POINTS = [
  { name: 'Finland', lon: 25, lat: 62 },
  { name: 'Spain', lon: -3.5, lat: 40 },
  { name: 'Greece', lon: 22, lat: 39 },
  { name: 'Portugal', lon: -8, lat: 39.5 },
  { name: 'Norway', lon: 9, lat: 61 },
] as const;

const loadLand = () => sharp('public/textures/land.jpg').raw().toBuffer({ resolveWithObject: true });
let land: Awaited<ReturnType<typeof loadLand>> | null = null;

async function textureColour(lon: number, lat: number): Promise<number[]> {
  land ??= await loadLand();
  const x = Math.min(land.info.width - 1, Math.round((lon / 360 + 0.5) * land.info.width));
  const y = Math.min(land.info.height - 1, Math.round((0.5 - lat / 180) * land.info.height));
  const i = (y * land.info.width + x) * 3;
  return [land.data[i], land.data[i + 1], land.data[i + 2]];
}

async function centreColour(page: Page): Promise<number[]> {
  // setView only schedules a frame; wait until the camera has actually rendered.
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  const png = Buffer.from(
    (await page.evaluate(() => window.__terrapin.snapshot())).split(',')[1],
    'base64',
  );
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  const i = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * info.channels;
  return [data[i], data[i + 1], data[i + 2]];
}

test('land samples the painted terrain at each country, not one flat colour', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 700 });
  await page.goto('/?seed=terrain');
  await expect(page.locator('#loader')).toHaveCount(0);

  const seen: number[][] = [];
  for (const point of POINTS) {
    await page.evaluate(
      ([lon, lat]) => window.__terrapin.setView({ lon, lat, zoom: 1.5 }),
      [point.lon, point.lat],
    );
    const got = await centreColour(page);
    const want = await textureColour(point.lon, point.lat);
    seen.push(got);
    for (let c = 0; c < 3; c++)
      expect(Math.abs(got[c] - want[c]), point.name).toBeLessThanOrEqual(16);
  }

  // Painted terrain varies; a flat fill (the ocean background) does not.
  const range = Math.max(...seen.flat()) - Math.min(...seen.flat());
  expect(range).toBeGreaterThan(60);
});
