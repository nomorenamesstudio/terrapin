import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { countryAt, regionWorld } from '../src/data/hitTest';
import { shuffle } from '../src/game/rng';
import { formatTime } from '../src/game/run';
import { DEFAULT_EXTRAS, activeCodes } from '../src/worldview';
import type { LonLat, WorldData } from '../src/types';

const SEED = 'e2e-stats';
const world: WorldData = JSON.parse(readFileSync('public/data/world.json', 'utf8'));
const EUROPE = activeCodes('europe', DEFAULT_EXTRAS);
const easy = regionWorld(world, new Set(EUROPE), true);
// The all-four-extras set (now the default) uses the legacy unsuffixed stats key.
const DEFAULT_STATS_KEY = 'terrapin.stats';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__terrapinCountMs = 0;
  });
});

async function noAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

async function resetStorage(page: Page): Promise<void> {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('#loader')).toHaveCount(0);
}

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

async function storedStats(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  }, DEFAULT_STATS_KEY);
}

test('the chart button is top left; statistics opens as its own screen, is axe clean in both themes, and closes on Back or Escape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await resetStorage(page);

  const statsButton = page.getByRole('button', { name: 'Statistics' });
  await expect(statsButton).toBeVisible();
  const box = await statsButton.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.x).toBeLessThan(390 * 0.25);
  expect(box!.y).toBeLessThan(80);
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);

  const settingsButton = page.getByRole('button', { name: 'Settings' });
  const settingsBox = await settingsButton.boundingBox();
  expect(settingsBox).toBeTruthy();
  expect(settingsBox!.x).toBeGreaterThan(390 * 0.75);

  await statsButton.click();
  const screen = page.locator('#stats-screen');
  await expect(screen).toBeVisible();
  await expect(screen).toContainText('Statistics');
  await expect(page.locator('#stats-started')).toHaveText('0');
  await expect(page.locator('#stats-finished')).toHaveText('0');
  await expect(page.locator('#stats-misses')).toHaveText('0');
  await expect(page.locator('#stats-chart')).toContainText('No Easy runs in Europe yet');
  await expect(page.locator('#stats-chart')).toContainText('Finish a Timed run');
  await expect(page.locator('#stats-chart svg polyline')).toHaveCount(0);
  await expect(page.locator('#start-screen')).toHaveAttribute('inert', '');
  await expect(screen.getByRole('button', { name: /Back/ })).toBeFocused();
  await noAxeViolations(page);

  await page.emulateMedia({ colorScheme: 'light' });
  await noAxeViolations(page);
  await page.emulateMedia({ colorScheme: 'dark' });

  await page.keyboard.press('Escape');
  await expect(screen).toBeHidden();
  await expect(statsButton).toBeFocused();
  await expect(page.locator('#start-screen')).not.toHaveAttribute('inert', '');

  await statsButton.click();
  await expect(screen).toBeVisible();
  await screen.getByRole('button', { name: /Back/ }).click();
  await expect(screen).toBeHidden();
  await expect(statsButton).toBeFocused();
});

test('with data: totals, bests per region and level, a hand-drawn graph with a table alternative, and a two-step reset', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await resetStorage(page);
  await page.evaluate(() => {
    // Legacy stats and bests were stored with all four extras on.
    localStorage.setItem('terrapin.extras', 'va,ps,xk,tw');
    const runs = Array.from({ length: 14 }, (_, i) => ({
      region: 'europe',
      level: 'easy',
      totalMs: 90_000 - i * 2_000,
      misses: i % 3 === 0 ? 1 : 0,
    }));
    localStorage.setItem(
      'terrapin.stats',
      JSON.stringify({ v: 1, started: 18, finished: 14, misses: 7, runs }),
    );
    localStorage.setItem(
      'terrapin.best.easy',
      JSON.stringify({
        v: 1,
        seed: 'old',
        level: 'easy',
        totalMs: 61_000,
        views: [[0, 15, 52, 1.5]],
        commits: [],
      }),
    );
    localStorage.setItem(
      'terrapin.best.africa.medium',
      JSON.stringify({
        v: 1,
        seed: 'old',
        level: 'medium',
        region: 'africa',
        totalMs: 120_000,
        views: [[0, 20, 2, 1.5]],
        commits: [],
      }),
    );
  });
  await page.reload();
  await expect(page.locator('#loader')).toHaveCount(0);

  await page.getByRole('button', { name: 'Statistics' }).click();
  const screen = page.locator('#stats-screen');
  await expect(screen).toBeVisible();
  await expect(page.locator('#stats-started')).toHaveText('18');
  await expect(page.locator('#stats-finished')).toHaveText('14');
  await expect(page.locator('#stats-misses')).toHaveText('7');

  // Bests are per region and level; a v1 Europe best is still Europe's.
  const best = page.locator('#stats-best');
  await expect(best).toContainText(formatTime(61_000));
  await expect(best).toContainText(formatTime(120_000));

  // Default graph is Europe / Easy: 14 improving runs, faster wording, a real line
  // and the screen-reader table alternative.
  await expect(page.locator('#stats-trend')).toContainText('faster');
  const line = page.locator('#stats-chart svg polyline');
  await expect(line).toHaveCount(1);
  const points = await line.getAttribute('points');
  expect(points!.trim().split(/\s+/)).toHaveLength(14);
  // The times improve every run, so the line must fall (screen y grows).
  const ys = points!.trim().split(/\s+/).map((p) => Number(p.split(',')[1]));
  for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThan(ys[i - 1]);
  // Axes say what the direction means: slowest at the top, fastest at the bottom,
  // and the first and latest runs at the ends.
  const chart = page.locator('#stats-chart');
  await expect(chart).toContainText(formatTime(90_000));
  await expect(chart).toContainText(formatTime(90_000 - 13 * 2_000));
  await expect(chart).toContainText(/first/i);
  await expect(chart).toContainText(/latest/i);
  await expect(page.locator('#stats-table tbody tr')).toHaveCount(14);
  await expect(page.locator('#stats-table')).toContainText(formatTime(90_000));
  await noAxeViolations(page);

  // Another region and level has its own empty graph.
  await page.locator('#stats-region .region-btn').click();
  await page.locator('#stats-region-list [data-region="africa"]').click();
  await page.locator('#stats-level').getByRole('button', { name: 'Hard', exact: true }).click();
  await expect(page.locator('#stats-chart')).toContainText('No Hard runs in Africa yet');
  await expect(page.locator('#stats-chart svg polyline')).toHaveCount(0);
  await expect(page.locator('#stats-table tbody tr')).toHaveCount(0);

  await page.locator('#stats-region .region-btn').click();
  await page.locator('#stats-region-list [data-region="europe"]').click();
  await page.locator('#stats-level').getByRole('button', { name: 'Easy', exact: true }).click();
  await expect(page.locator('#stats-chart svg polyline')).toHaveCount(1);

  // Reset is two deliberate taps: the first opens a modal, and Cancel keeps
  // everything and returns focus to the button.
  const resetDialog = page.locator('#reset-dialog');
  await expect(resetDialog).toBeHidden();
  await page.locator('#btn-stats-reset').click();
  await expect(resetDialog).toBeVisible();
  await expect(resetDialog).toContainText('Reset statistics?');
  await expect(page.locator('#btn-stats-cancel')).toBeFocused();
  await expect(page.locator('#stats-started')).toHaveText('18');
  await noAxeViolations(page);
  await page.locator('#btn-stats-cancel').click();
  await expect(resetDialog).toBeHidden();
  await expect(page.locator('#btn-stats-reset')).toBeFocused();
  await expect(page.locator('#stats-started')).toHaveText('18');

  // Escape and a backdrop tap cancel too, leaving the statistics untouched.
  await page.locator('#btn-stats-reset').click();
  await page.keyboard.press('Escape');
  await expect(resetDialog).toBeHidden();
  await expect(page.locator('#btn-stats-reset')).toBeFocused();
  await expect(page.locator('#stats-started')).toHaveText('18');
  await page.locator('#btn-stats-reset').click();
  await page.mouse.click(5, 5);
  await expect(resetDialog).toBeHidden();
  await expect(page.locator('#stats-started')).toHaveText('18');

  await page.locator('#btn-stats-reset').click();
  await page.locator('#btn-stats-confirm').click();
  await expect(resetDialog).toBeHidden();
  await expect(page.locator('#btn-stats-reset')).toBeFocused();
  await expect(page.locator('#stats-started')).toHaveText('0');
  await expect(page.locator('#stats-finished')).toHaveText('0');
  await expect(page.locator('#stats-misses')).toHaveText('0');
  await expect(page.locator('#stats-best')).toContainText('\u2014');
  await expect(page.locator('#stats-best')).not.toContainText(formatTime(61_000));
  const cleared = await page.evaluate(() => ({
    stats: localStorage.getItem('terrapin.stats'),
    best: localStorage.getItem('terrapin.best.easy'),
  }));
  expect(cleared.stats).toBeNull();
  expect(cleared.best).toBeNull();
});

test('a run counts as started, an abandoned one as started only, and replay playback records nothing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await resetStorage(page);
  await page.goto(`/?seed=${SEED}&level=easy`);
  await expect(page.locator('#loader')).toHaveCount(0);

  // First run: abandon it by starting a new one.
  await page.getByRole('button', { name: 'Start' }).click();
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().index)).toBe(0);
  await page.locator('#btn-restart').click();
  const seed = await page.evaluate(() => window.__terrapin.state().seed);
  expect(seed).not.toBe(SEED);
  let stats = await storedStats(page);
  expect(stats.started).toBe(2);
  expect(stats.finished).toBe(0);
  expect(stats.runs).toEqual([]);

  // Finish the second run for real.
  const order = shuffle([...EUROPE].sort(), seed);
  for (const code of order) await commitOne(page, code);
  await expect(page.locator('#end-screen')).toBeVisible();
  stats = await storedStats(page);
  expect(stats.started).toBe(2);
  expect(stats.finished).toBe(1);
  expect(stats.misses).toBe(0);
  expect((stats.runs as unknown[]).length).toBe(1);

  const beforeReplay = JSON.stringify(stats);
  await page.getByRole('button', { name: 'Watch replay' }).click();
  await page.waitForTimeout(600);
  expect(JSON.stringify(await storedStats(page))).toBe(beforeReplay);
  await page.getByRole('button', { name: 'Stop' }).click();
  expect(JSON.stringify(await storedStats(page))).toBe(beforeReplay);
});
