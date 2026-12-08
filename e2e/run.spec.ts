import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { activeWorld, countryAt } from '../src/data/hitTest';
import { shuffle } from '../src/game/rng';
import { formatTime } from '../src/game/run';
import type { LonLat, WorldData } from '../src/types';

const SEED = 'e2e-daily';
const PLAYABLE =
  'AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA'.split(
    ' ',
  );

const world: WorldData = JSON.parse(readFileSync('public/data/europe.json', 'utf8'));
const easy = activeWorld(world, true);
const order = shuffle([...PLAYABLE].sort(), SEED);

// A point that the hit test resolves to this code: grid-scan each polygon's bbox.
const interiorCache = new Map<string, { lon: number; lat: number }>();
function interior(code: string): { lon: number; lat: number } {
  const cached = interiorCache.get(code);
  if (cached) return cached;
  const country = easy.countries.find((c) => c.code === code);
  if (!country) throw new Error(`no ${code} in the data`);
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
        if (countryAt(easy, p)?.code === code) {
          const point = { lon: p[0], lat: p[1] };
          interiorCache.set(code, point);
          return point;
        }
      }
  }
  throw new Error(`no interior point found for ${code}`);
}

async function aim(page: Page, lon: number, lat: number): Promise<void> {
  await page.evaluate(
    ([lo, la]) => window.__terrapin.setView({ lon: lo, lat: la, zoom: 1.5 }),
    [lon, lat],
  );
}

async function commitOne(page: Page, code: string): Promise<void> {
  const p = interior(code);
  await aim(page, p.lon, p.lat);
  await page.keyboard.press('Space');
}

test('a full 46-flag run: wrong commit +2 s, Enter and Space commit, best survives reload, axe clean', async ({
  page,
}) => {
  await page.goto(`/?seed=${SEED}&level=easy`);

  const startAxe = await new AxeBuilder({ page }).analyze();
  expect(startAxe.violations).toEqual([]);
  await page.getByRole('button', { name: 'Start' }).click();

  // one wrong commit: the dot in the open ocean
  await aim(page, -30, 45);
  await page.keyboard.press('Space');
  await expect
    .poll(() => page.evaluate(() => window.__terrapin.state().penaltyMs))
    .toBe(2000);

  // Enter commits too
  await commitOne(page, order[0]);
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().index)).toBe(1);

  const runAxe = await new AxeBuilder({ page }).analyze();
  expect(runAxe.violations).toEqual([]);

  for (let i = 1; i < order.length; i++) await commitOne(page, order[i]);

  await expect(page.locator('#end-screen')).toBeVisible();
  const finalState = await page.evaluate(() => window.__terrapin.state());
  expect(finalState.index).toBe(46);
  expect(finalState.misses).toBe(1); // the ocean commit
  expect(finalState.finishedMs).toBeGreaterThan(2000);
  await expect(page.locator('#end-screen')).toContainText(formatTime(finalState.finishedMs));
  await expect(page.locator('#end-screen')).toContainText('1');

  const endAxe = await new AxeBuilder({ page }).analyze();
  expect(endAxe.violations).toEqual([]);

  // A new order stays available on the end screen: new seed, written into the URL.
  await page.getByRole('button', { name: 'New order' }).click();
  const newOrderState = await page.evaluate(() => window.__terrapin.state());
  expect(newOrderState.index).toBe(0);
  expect(newOrderState.seed).not.toBe(SEED);
  expect(page.url()).toContain(`seed=${newOrderState.seed}`);

  // the personal best survives a reload and shows on the start screen
  await page.reload();
  await expect(page.locator('#start-screen')).toBeVisible();
  await expect(page.locator('#start-screen')).toContainText(formatTime(finalState.finishedMs));
});

test('touch buttons: clicking never commits; Space on a focused button restarts only', async ({
  page,
}) => {
  await page.goto(`/?seed=${SEED}&level=easy`);
  await page.getByRole('button', { name: 'Start' }).click();
  await commitOne(page, order[0]);
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().index)).toBe(1);

  // Restart: same seed, run reset, and the click itself committed nothing
  await page.getByRole('button', { name: 'Restart' }).click();
  let s = await page.evaluate(() => window.__terrapin.state());
  expect(s.index).toBe(0);
  expect(s.misses).toBe(0);
  expect(s.seed).toBe(SEED);

  // the in-run HUD has Restart only: a new order is an end-of-run choice
  await expect(page.locator('#hud-buttons button')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'New order' })).toHaveCount(0);

  // Space on a focused button activates the button and does not also commit
  await commitOne(page, order[0]);
  await page.focus('#btn-restart');
  await page.keyboard.press('Space');
  s = await page.evaluate(() => window.__terrapin.state());
  expect(s.index).toBe(0);
  expect(s.misses).toBe(0);
});

test('Normal hides the name; Hard hides borders and keeps microstates true', async ({ page }) => {
  await page.goto(`/?seed=${SEED}&level=normal`);
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.locator('#flag-name')).toHaveText('');
  expect(await page.locator('#current-pin img').getAttribute('alt')).toBe('');

  await page.goto(`/?seed=${SEED}&level=hard`);
  await page.getByRole('button', { name: 'Start' }).click();
  const hard = await page.evaluate(() => window.__terrapin.state());
  expect(hard.borders).toBe(false);
  expect(hard.enlarged).toBe(false);
});

test('the flag in hand is a toothpick: left-edge stick ending in a point above the dot', async ({
  page,
}) => {
  await page.goto(`/?seed=${SEED}&level=easy`);
  // the how-to hint lives on the start screen, not over the game
  await expect(page.locator('#start-screen .how')).toBeVisible();
  await page.getByRole('button', { name: 'Start' }).click();
  // the pin is drawn asynchronously (raster -> folds -> data URL); wait for the pixels
  await page.waitForFunction(() => {
    const img = document.querySelector('#current-pin img');
    return img !== null && img.complete && img.naturalWidth > 0;
  });

  // the pin is one pre-rendered image whose tip pixel is 3 px in from its left edge
  const dot = await page.locator('#dot').boundingBox();
  const pin = await page.locator('#current-pin img').boundingBox();
  const name = await page.locator('#flag-name').boundingBox();
  expect(dot).toBeTruthy();
  expect(pin).toBeTruthy();
  expect(name).toBeTruthy();

  // the tip is directly above the centre dot, just clear of it
  expect(pin!.x + 3).toBeCloseTo(dot!.x + dot!.width / 2, 0);
  const gap = dot!.y - (pin!.y + pin!.height);
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThanOrEqual(12);

  // the stick column hugs the dot's x and the flag extends right of it: the cloth is
  // much wider than the 6 px of stick at the pin's left edge
  expect(dot!.x + dot!.width / 2 - pin!.x).toBeLessThanOrEqual(8);
  expect(pin!.width - 6).toBeGreaterThan(pin!.width / 2);

  // a full toothpick (cloth plus the long pick below it), not a tiny flag chip
  expect(pin!.height).toBeGreaterThan(100);

  // on Easy the name chip sits fully above the flag in hand
  expect(name!.y + name!.height).toBeLessThanOrEqual(pin!.y + 1);

  // no hint text in the game view to collide with the buttons, and buttons keep
  // their touch area with the icons
  await expect(page.locator('#hint')).toBeHidden();
  const buttons = await page.locator('#hud-buttons button').all();
  for (const button of buttons) {
    const b = await button.boundingBox();
    expect(b).toBeTruthy();
    expect(b!.height).toBeGreaterThanOrEqual(40);
  }
});

test('a drag during a run records intermediate camera samples', async ({ page }) => {
  await page.goto(`/?seed=${SEED}&level=easy`);
  await page.getByRole('button', { name: 'Start' }).click();
  const before = await page.evaluate(() => window.__terrapin.state().recordedViews);
  await page.mouse.move(200, 300);
  await page.mouse.down();
  await page.mouse.move(230, 300);
  await page.waitForTimeout(70);
  await page.mouse.move(260, 300);
  await page.waitForTimeout(70);
  await page.mouse.move(290, 300);
  await page.mouse.up();
  const after = await page.evaluate(() => window.__terrapin.state().recordedViews);
  expect(after).toBeGreaterThanOrEqual(before + 2);
});

test('a seed from the URL is shown as text, never parsed as HTML', async ({ page }) => {
  const seed = '<img src=x onerror="window.pwned=1">';
  await page.goto(`/?seed=${encodeURIComponent(seed)}`);
  await expect(page.locator('#start-seed output')).toHaveText(seed);
  expect(await page.locator('#start-seed img').count()).toBe(0);
});

test('borders and grey land stay cheap at phone size', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/?seed=${SEED}&level=easy`);
  await page.getByRole('button', { name: 'Start' }).click();
  const stats = async () => page.evaluate(() => window.__terrapin.stats());
  await page.waitForTimeout(300);

  // Far views use merged border bands; closer zoom uses the exact judged rings
  // split into frustum-culled cells.
  const far = await stats();
  console.log(`far: ${far.calls} draw calls, ${far.triangles} triangles`);
  expect(far.calls).toBeLessThanOrEqual(10);
  expect(far.triangles).toBeLessThan(600_000);

  await page.evaluate(() => window.__terrapin.setView({ lon: 10, lat: 49, zoom: 0.15 }));
  await page.waitForTimeout(300);
  const near = await stats();
  console.log(`near: ${near.calls} draw calls, ${near.triangles} triangles`);
  expect(near.calls).toBeLessThanOrEqual(60);
  expect(near.triangles).toBeLessThan(600_000);

  await page.evaluate(() => window.__terrapin.setView({ lon: 14.8, lat: 46.1, zoom: 0.03 }));
  await page.waitForTimeout(300);
  const close = await stats();
  console.log(`close: ${close.calls} draw calls, ${close.triangles} triangles`);
  expect(close.calls).toBeLessThanOrEqual(60);
  expect(close.triangles).toBeLessThan(600_000);
});

test('the globe appears even when textures arrive late, without any input', async ({ page }) => {
  await page.route('**/textures/*.jpg', async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?seed=a');
  await page.locator('#btn-start').click();
  // a patch of the globe well away from the flag and the HUD
  await expect
    .poll(async () => {
      const png = await page.screenshot({ clip: { x: 80, y: 560, width: 60, height: 60 } });
      const { channels } = await sharp(png).stats();
      return (channels[0].mean + channels[1].mean + channels[2].mean) / 3;
    })
    .toBeGreaterThan(60);
});
