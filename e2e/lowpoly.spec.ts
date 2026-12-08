import sharp from 'sharp';
import { expect, test, type Page } from '@playwright/test';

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

  const arctic = await patchStats(page, 0, 85, 1.2);
  console.log(`low-poly ice: ${(arctic.ice * 100).toFixed(0)}% ice-coloured pixels`);
  expect(arctic.ice).toBeGreaterThan(0.08);
});
