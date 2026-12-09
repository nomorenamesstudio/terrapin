import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { countryAt, regionWorld } from '../src/data/hitTest';
import { shuffle } from '../src/game/rng';
import { DEFAULT_EXTRAS, activeCodes } from '../src/worldview';
import type { LonLat, WorldData } from '../src/types';

const world: WorldData = JSON.parse(readFileSync('public/data/world.json', 'utf8'));
const EUROPE = activeCodes('europe', DEFAULT_EXTRAS);
const easy = regionWorld(world, new Set(EUROPE), true);
const SEED = 'e2e-cork';
const order = shuffle([...EUROPE].sort(), SEED);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__terrapinCountMs = 0;
  });
});

const interiorCache = new Map<string, { lon: number; lat: number }>();
function interior(code: string): { lon: number; lat: number } {
  const cached = interiorCache.get(code);
  if (cached) return cached;
  const country = easy.countries.find((c) => c.code === code);
  if (!country) throw new Error(`no ${code} in the data`);
  let loose: { lon: number; lat: number } | null = null;
  for (const poly of country.polygons) {
    const ring = poly[0];
    let minX = 180;
    let minY = 90;
    let maxX = -180;
    let maxY = -90;
    for (const [x, y] of ring) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    for (let i = 0; i <= 24; i++)
      for (let j = 0; j <= 24; j++) {
        const p: LonLat = [minX + ((maxX - minX) * i) / 24, minY + ((maxY - minY) * j) / 24];
        if (countryAt(easy, p)?.code !== code) continue;
        if (!loose) loose = { lon: p[0], lat: p[1] };
        // Prefer a point with land margin, so the screen-centre pixel is solidly
        // inside the country and not on a coast where the id mask goes to sea.
        // Tiny enlarged states have no such margin; the loose point is enough.
        const solid = [-0.35, 0, 0.35].every((dx) =>
          [-0.25, 0, 0.25].every(
            (dy) => countryAt(easy, [p[0] + dx, p[1] + dy])?.code === code,
          ),
        );
        if (!solid) continue;
        const point = { lon: p[0], lat: p[1] };
        interiorCache.set(code, point);
        return point;
      }
  }
  if (loose) {
    interiorCache.set(code, loose);
    return loose;
  }
  throw new Error(`no interior point found for ${code}`);
}

async function centrePixel(page: Page): Promise<[number, number, number]> {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  const png = Buffer.from(
    (await page.evaluate(() => window.__terrapin.snapshot())).split(',')[1],
    'base64',
  );
  const { default: sharp } = await import('sharp');
  const image = sharp(png);
  const meta = await image.metadata();
  const { data, info } = await image
    .extract({
      left: Math.floor((meta.width ?? 390) / 2),
      top: Math.floor((meta.height ?? 844) / 2),
      width: 1,
      height: 1,
    })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return [data[0], data[1], data[2]] as [number, number, number];
}

async function commitOne(page: Page, code: string): Promise<void> {
  const p = interior(code);
  await page.evaluate(
    ([lo, la]) => window.__terrapin.setView({ lon: lo, lat: la, zoom: 1.5 }),
    [p.lon, p.lat],
  );
  await page.keyboard.press('Space');
}

test('the count-in holds the flag and clock on Cork before the first flag', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__terrapinCountMs = 1200;
    localStorage.setItem('terrapin.globeStyle', 'cork');
  });
  await page.goto(`/?seed=${SEED}&level=easy`);
  await expect(page.locator('#loader')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().style)).toBe('cork');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.locator('#countdown')).toHaveText('3');
  await expect(page.locator('#current-pin')).toBeHidden();
  await page.keyboard.press('Space');
  expect(await page.evaluate(() => window.__terrapin.state().index)).toBe(-1);
  await expect(page.locator('#countdown')).toHaveText('');
  await expect(page.locator('#current-pin')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().index)).toBe(0);
  expect(await page.evaluate(() => window.__terrapin.state().misses)).toBe(0);
});

test('Settings offers a third Cork style that loads lazily with a calm state and persists', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const zenRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/zen/')) zenRequests.push(request.url());
  });
  await page.goto(`/?seed=${SEED}&level=easy`);
  await expect(page.locator('#loader')).toHaveCount(0);
  expect(zenRequests).toEqual([]); // Atlas pays nothing for a style it is not using

  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.locator('#settings-screen');
  await expect(settings.getByRole('button', { name: 'Atlas', exact: true })).toBeVisible();
  await expect(settings.getByRole('button', { name: 'Low-poly', exact: true })).toBeVisible();
  await expect(settings.getByRole('button', { name: 'Cork', exact: true })).toBeVisible();

  await page.route('**/zen/height.webp', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 700));
    await route.continue();
  });
  await settings.getByRole('button', { name: 'Cork', exact: true }).click();
  await expect(page.locator('#cork-loading')).toBeVisible();
  await expect(page.locator('#cork-loading')).toContainText('cork');
  await expect
    .poll(() => page.evaluate(() => window.__terrapin.state().style), { timeout: 60_000 })
    .toBe('cork');
  await expect(page.locator('#cork-loading')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('terrapin.globeStyle'))).toBe('cork');
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations).toEqual([]);

  await page.reload();
  await expect(page.locator('#loader')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().style)).toBe('cork');
});

test('a failed Cork load falls back to Atlas with a message and remembers Atlas', async ({ page }) => {
  await page.route('**/zen/*.webp', (route) => route.abort());
  await page.goto(`/?seed=${SEED}&level=easy`);
  await expect(page.locator('#loader')).toHaveCount(0);
  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.locator('#settings-screen');
  await settings.getByRole('button', { name: 'Cork', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().style)).toBe('atlas');
  await expect(settings.locator('#settings-style-hint')).toContainText('could not load');
  await expect(settings.getByRole('button', { name: 'Atlas', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await page.evaluate(() => localStorage.getItem('terrapin.globeStyle'))).toBe('atlas');
});

test('Hard on Cork hides country borders and keeps true-size states, coasts and blue sea', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem('terrapin.globeStyle', 'cork');
  });
  await page.goto(`/?seed=${SEED}&level=hard`);
  await expect(page.locator('#loader')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().style)).toBe('cork');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.locator('#current-pin')).toBeVisible();

  const rules = await page.evaluate(() => window.__terrapin.state());
  expect(rules.borders).toBe(false);
  expect(rules.enlarged).toBe(false);

  // The sea is still dyed blue and the land is still cork, so Hard hides only the
  // country lines: relief, coastlines and the blue shelf remain.
  await page.evaluate(() => window.__terrapin.setView({ lon: 3, lat: 40, zoom: 1.5 }));
  const sea = await centrePixel(page);
  await page.evaluate(() => window.__terrapin.setView({ lon: 10, lat: 48, zoom: 1.5 }));
  const land = await centrePixel(page);
  expect(sea[2]).toBeGreaterThan(sea[1] + 8);
  expect(sea[2]).toBeGreaterThan(sea[0] + 20);
  expect(land[2]).toBeLessThan(land[1] + 8);

  // A fill still lands instantly on Hard's true-size shape set.
  await commitOne(page, order[0]);
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().index)).toBe(1);
  expect(await page.evaluate(() => window.__terrapin.state().painted)).toBe(1);
});

test('Speedrun on Cork fills at once, survives replay, restart and repeated style switches', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem('terrapin.globeStyle', 'cork');
  });
  await page.goto(`/?seed=${SEED}&level=easy`);
  await expect(page.locator('#loader')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().style)).toBe('cork');

  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.locator('#current-pin')).toBeVisible();

  // The fill is immediate and painted, not a cork-coloured wash: the centre pixel
  // changes between the natural globe and the same country a frame after the commit.
  const first = interior(order[0]);
  await page.evaluate(
    ([lo, la]) => window.__terrapin.setView({ lon: lo, lat: la, zoom: 1.5 }),
    [first.lon, first.lat],
  );
  const before = await centrePixel(page);
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().index)).toBe(1);
  const after = await centrePixel(page);
  expect(after).not.toEqual(before);

  await commitOne(page, order[1]);
  await commitOne(page, order[2]);
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().index)).toBe(3);
  expect(await page.evaluate(() => window.__terrapin.state().planted)).toBe(3);

  // Perform the whole run so the replay and end screen have marks to repaint.
  for (const code of order.slice(3)) await commitOne(page, code);
  await expect(page.locator('#end-screen')).toBeVisible();
  await page.getByRole('button', { name: /replay/i }).click();
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().playing)).toBe(true);
  await expect
    .poll(() => page.evaluate(() => window.__terrapin.state().replayIndex), { timeout: 30_000 })
    .toBeGreaterThan(0);
  const stop = page.getByRole('button', { name: 'Stop replay' });
  if (await stop.isVisible()) await stop.click();
  await expect(page.locator('#end-screen')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().painted)).toBe(
    EUROPE.length,
  );

  // Play again restarts on cork: the paint and the pins clear, and the run starts over.
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().index)).toBe(0);
  expect(await page.evaluate(() => window.__terrapin.state().planted)).toBe(0);
  expect(await page.evaluate(() => window.__terrapin.state().painted)).toBe(0);

  // Back to menu leaves the cork run cleanly.
  await page.getByRole('button', { name: 'Back to menu' }).click();
  await page.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(page.locator('#start-screen')).toBeVisible();
  await expect(page.locator('#hud')).toBeHidden();

  // Switching styles repeatedly must release the cork context each time.
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  for (let i = 0; i < 6; i++) {
    const style = i % 2 === 0 ? 'atlas' : 'cork';
    await page.evaluate((s) => window.__terrapin.setStyle(s), style);
    await expect.poll(() => page.evaluate(() => window.__terrapin.state().style)).toBe(style);
    await expect(page.locator('#globe-cork')).toHaveCount(style === 'cork' ? 1 : 0);
  }
  expect(errors.filter((text) => /webgl|context/i.test(text))).toEqual([]);

  // Report the phone numbers that matter for the cork look.
  await page.evaluate((s) => window.__terrapin.setStyle(s), 'cork');
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().style)).toBe('cork');
  const stats = await page.evaluate(() => window.__terrapin.stats());
  const bench = await page.evaluate(() => window.__terrapin.bench(30));
  const afterBench = await page.evaluate(() => window.__terrapin.stats());
  console.log(`cork: ${stats.calls} calls, ${stats.triangles} triangles`);
  console.log(`cork after motion: ${afterBench.calls} calls, ${afterBench.triangles} triangles`);
  console.log(`cork software render: ${bench.fps.toFixed(1)} fps (${bench.ms.toFixed(0)} ms / ${bench.frames} frames)`);
});
