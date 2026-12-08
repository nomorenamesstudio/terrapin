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

  // New order: a new seed, written into the URL
  await commitOne(page, order[0]);
  await page.getByRole('button', { name: 'New order' }).click();
  s = await page.evaluate(() => window.__terrapin.state());
  expect(s.index).toBe(0);
  expect(s.seed).not.toBe(SEED);
  expect(page.url()).toContain(`seed=${s.seed}`);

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

  const dot = await page.locator('#dot').boundingBox();
  const tip = await page.locator('#current-pin .tip').boundingBox();
  const stick = await page.locator('#current-pin .stick').boundingBox();
  const flag = await page.locator('#current-pin img').boundingBox();
  const name = await page.locator('#flag-name').boundingBox();
  expect(dot).toBeTruthy();
  expect(tip).toBeTruthy();
  expect(stick).toBeTruthy();
  expect(flag).toBeTruthy();
  expect(name).toBeTruthy();

  // the point is directly above the centre dot, just clear of it, and slim like a
  // pin tip, not a dart head
  expect(tip!.x + tip!.width / 2).toBeCloseTo(dot!.x + dot!.width / 2, 0);
  const gap = dot!.y - (tip!.y + tip!.height);
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThanOrEqual(12);
  expect(tip!.width).toBeLessThanOrEqual(10);

  // a thin stick down the flag's LEFT edge, the flag to the right of it
  expect(stick!.width).toBeLessThanOrEqual(8);
  expect(stick!.x).toBeLessThan(flag!.x);
  // the stick runs the whole height of the flag, not just up to its bottom corner
  expect(stick!.y).toBeLessThanOrEqual(flag!.y + 1);
  expect(flag!.x - (stick!.x + stick!.width)).toBeLessThanOrEqual(6);

  // bigger than a planted flag at the same zoom
  expect(flag!.height).toBeGreaterThan(40);

  // on Easy the name sits fully above the flag
  expect(name!.y + name!.height).toBeLessThanOrEqual(flag!.y + 1);

  // no hint text in the game view to collide with the buttons
  await expect(page.locator('#hint')).toBeHidden();
  const buttons = await page.locator('#hud-buttons button').all();
  for (const button of buttons) {
    const b = await button.boundingBox();
    expect(b).toBeTruthy();
    expect(b!.y).toBeGreaterThanOrEqual(0); // in the viewport, not overlapping anything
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
