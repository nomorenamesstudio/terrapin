import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { countryAt, regionWorld } from '../src/data/hitTest';
import { shuffle } from '../src/game/rng';
import { REGION_START } from '../src/regions';
import { DEFAULT_EXTRAS, activeCodes } from '../src/worldview';
import type { LonLat, WorldData } from '../src/types';

const SEED = 'e2e-back';
const world: WorldData = JSON.parse(readFileSync('public/data/world.json', 'utf8'));
const EUROPE = activeCodes('europe', DEFAULT_EXTRAS);
const easy = regionWorld(world, new Set(EUROPE), true);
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

async function commitOne(page: Page, code: string): Promise<void> {
  const p = interior(code);
  await page.evaluate(
    ([lo, la]) => window.__terrapin.setView({ lon: lo, lat: la, zoom: 1.5 }),
    [p.lon, p.lat],
  );
  await page.keyboard.press('Space');
}

const dialog = (page: Page) => page.locator('#leave-dialog');

test('the back button is top left, opens a confirmation, and no button/backdrop input reaches the globe', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/?seed=${SEED}&level=easy`);
  await page.getByRole('button', { name: 'Start' }).click();
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().index)).toBe(0);

  const back = page.getByRole('button', { name: 'Back to menu' });
  await expect(back).toBeVisible();
  const box = await back.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.x).toBeLessThan(390 * 0.25);
  expect(box!.y).toBeLessThan(80);
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);

  // a wheel over the button must not zoom the globe behind it
  const before = await page.evaluate(() => window.__terrapin.view());
  await page.evaluate(() => {
    document
      .querySelector('#btn-back')!
      .dispatchEvent(new WheelEvent('wheel', { deltaY: -300, bubbles: true, cancelable: true }));
  });
  expect(await page.evaluate(() => window.__terrapin.view())).toEqual(before);

  await back.click();
  await expect(dialog(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Keep playing' })).toBeFocused();
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations).toEqual([]);
  expect(await page.evaluate(() => window.__terrapin.view())).toEqual(before);
  expect(await page.evaluate(() => window.__terrapin.state().index)).toBe(0);

  // the clock keeps running while the player thinks
  const firstClock = await page.locator('#hud-timer').textContent();
  await page.waitForTimeout(350);
  expect(await page.locator('#hud-timer').textContent()).not.toBe(firstClock);

  // the backdrop only closes the modal: it neither commits nor moves the globe
  await page.mouse.click(8, 8);
  await expect(dialog(page)).toBeHidden();
  expect(await page.evaluate(() => window.__terrapin.state().index)).toBe(0);
  expect(await page.evaluate(() => window.__terrapin.view())).toEqual(before);

  // Escape opens it during a run, and Escape closes it (= keep playing)
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator('#hud')).toBeVisible();
  expect(await page.evaluate(() => window.__terrapin.state().index)).toBe(0);
});

test('the back button fits 320px wide without touching the timer', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`/?seed=${SEED}&level=easy`);
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.locator('#hud-timer')).toBeVisible();
  const back = await page.getByRole('button', { name: 'Back to menu' }).boundingBox();
  const timer = await page.locator('#hud-timer').boundingBox();
  expect(back).toBeTruthy();
  expect(timer).toBeTruthy();
  expect(back!.x + back!.width).toBeLessThanOrEqual(timer!.x);
  expect(back!.x).toBeGreaterThanOrEqual(0);
});

test('Escape on the start screen keeps its current behaviour', async ({ page }) => {
  await page.goto(`/?seed=${SEED}&level=easy`);
  await expect(page.locator('#start-screen')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator('#start-screen')).toBeVisible();
});

test('Leave discards a started run: no best or history, cleared globe, start view, fresh order', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/?seed=${SEED}&level=easy`);
  await page.getByRole('button', { name: 'Start' }).click();
  await commitOne(page, order[0]);
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().index)).toBe(1);
  await expect(page.locator('#pins .pin')).toHaveCount(1);

  const seed = await page.evaluate(() => window.__terrapin.state().seed);
  await page.getByRole('button', { name: 'Back to menu' }).click();
  await page.getByRole('button', { name: 'Leave', exact: true }).click();

  await expect(page.locator('#start-screen')).toBeVisible();
  await expect(page.locator('#hud')).toBeHidden();
  await expect(page.locator('#end-screen')).toBeHidden();
  await expect(page.locator('#pins .pin')).toHaveCount(0);
  expect(await page.evaluate(() => window.__terrapin.state().index)).toBe(-1);
  expect(await page.evaluate(() => window.__terrapin.view())).toEqual(REGION_START.europe);

  const stored = await page.evaluate(() => {
    // The all-four-extras set (now the default) uses the legacy unsuffixed stats key.
    const raw = localStorage.getItem('terrapin.stats');
    return {
      stats: raw ? (JSON.parse(raw) as Record<string, unknown>) : null,
      best: localStorage.getItem('terrapin.best.easy'),
    };
  });
  expect(stored.stats).toMatchObject({ started: 1, finished: 0, runs: [] });
  expect(stored.best).toBeNull();

  // starting again shuffles a new order
  await page.getByRole('button', { name: 'Start' }).click();
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().index)).toBe(0);
  expect(await page.evaluate(() => window.__terrapin.state().seed)).not.toBe(seed);
});

test('Leave during the count-in cancels it, so no run starts later', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__terrapinCountMs = 300;
  });
  await page.goto(`/?seed=${SEED}&level=easy`);
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.locator('#countdown')).toHaveText('3');
  await page.getByRole('button', { name: 'Back to menu' }).click();
  await expect(dialog(page)).toBeVisible();
  // the count-in may carry on under the modal
  await expect(page.locator('#countdown')).toHaveText('2');
  await page.getByRole('button', { name: 'Leave', exact: true }).click();

  await expect(page.locator('#start-screen')).toBeVisible();
  await expect(page.locator('#hud')).toBeHidden();
  await page.waitForTimeout(1000);
  await expect(page.locator('#hud')).toBeHidden();
  await expect(page.locator('#start-screen')).toBeVisible();
  expect(await page.evaluate(() => window.__terrapin.state().index)).toBe(-1);
  const stats = await page.evaluate(() => localStorage.getItem('terrapin.stats'));
  expect(stats).toBeNull(); // the count-in never started a run
});

test('during replay playback the back button leaves to the menu directly, no modal', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/?seed=${SEED}&level=easy`);
  await page.getByRole('button', { name: 'Start' }).click();
  const points = order.map((code) => interior(code));
  await page.evaluate((pts) => {
    const app = document.querySelector('#app')!;
    for (const p of pts) {
      window.__terrapin.setView({ lon: p.lon, lat: p.lat, zoom: 1.5 });
      app.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    }
  }, points);
  await expect(page.locator('#end-screen')).toBeVisible();

  await page.getByRole('button', { name: 'Watch replay' }).click();
  await expect(page.getByRole('button', { name: 'Stop replay' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back to menu' })).toBeVisible();

  await page.getByRole('button', { name: 'Back to menu' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator('#start-screen')).toBeVisible();
  await expect(page.locator('#hud')).toBeHidden();
  expect(await page.evaluate(() => window.__terrapin.state().playing)).toBe(false);
});

test('after Keep playing, Space commits again instead of reopening the modal', async ({ page }) => {
  await page.goto(`/?seed=${SEED}&level=easy`);
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: 'Back to menu' }).click();
  await page.getByRole('button', { name: 'Keep playing' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator('#app')).toBeFocused(); // the close event is queued
  await commitOne(page, order[0]);
  await expect(dialog(page)).toBeHidden();
  expect(await page.evaluate(() => window.__terrapin.state().index)).toBe(1);
});

test('the end screen goes back to the menu with a clean globe', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/?seed=${SEED}&level=easy`);
  await page.getByRole('button', { name: 'Start' }).click();
  await page.evaluate((pts) => {
    const app = document.querySelector('#app')!;
    for (const p of pts) {
      window.__terrapin.setView({ lon: p.lon, lat: p.lat, zoom: 1.5 });
      app.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    }
  }, order.map(interior));
  await expect(page.locator('#end-screen')).toBeVisible();
  await page.screenshot({ path: '.artifacts/back/end-390x844.png' });

  await page.getByRole('button', { name: 'Back to menu' }).click();
  await expect(page.locator('#start-screen')).toBeVisible();
  await expect(page.locator('#end-screen')).toBeHidden();
  await expect(page.locator('#pins .pin')).toHaveCount(0);
});
