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
const nameOf = new Map(easy.countries.map((c) => [c.code, c.name]));
// The default extras set is all four on, so its key is va-ps-xk-tw, not none.
const ZEN_KEY = 'terrapin.zen.progress.europe.easy.va-ps-xk-tw';
const ZEN_NORMAL_KEY = 'terrapin.zen.progress.europe.normal.va-ps-xk-tw';

type ZenState = {
  region: string;
  level: string;
  extras: string[];
  crimea: string;
  order: string[];
  total: number;
  index: number;
  next: string | null;
  finished: boolean;
  planted: number;
  painted: number;
  muted: boolean;
};

const state = (page: Page): Promise<ZenState> =>
  page.evaluate(() => (window as unknown as { __zen: { state(): ZenState } }).__zen.state());

const setView = (page: Page, lon: number, lat: number): Promise<void> =>
  page.evaluate(
    ([lo, la]) =>
      (window as unknown as { __zen: { setView(v: { lon: number; lat: number; zoom: number }): void } }).__zen.setView(
        { lon: lo, lat: la, zoom: 1.5 },
      ),
    [lon, lat],
  );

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

async function openZen(page: Page): Promise<void> {
  await expect(page.locator('#loader')).toHaveCount(0);
  await page.locator('#btn-start').click();
  await expect(page.locator('#zen-root')).toBeVisible({ timeout: 90_000 });
  await page.waitForFunction(() => !!(window as unknown as { __zen?: unknown }).__zen);
}

async function commitCode(page: Page, code: string): Promise<void> {
  const p = interior(code);
  await setView(page, p.lon, p.lat);
  await page.keyboard.press('Space');
}

async function backToMenu(page: Page): Promise<void> {
  await page.locator('#zen-back').click();
  await expect(page.locator('#zen-root')).toHaveCount(0);
  await expect(page.locator('#start-screen')).toBeVisible();
}

async function noAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

test.describe('mode switch', () => {
  test('defaults to Speedrun, remembers Zen, fits 390x844 and stays usable at 320x640', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expect(page.locator('#loader')).toHaveCount(0);

    await expect(page.locator('#start-modes button[data-mode="speedrun"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('#start-modes button[data-mode="zen"]')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(await page.evaluate(() => localStorage.getItem('terrapin.mode'))).toBeNull();

    const fit = await page.evaluate(() => {
      const sheet = document.querySelector('#start-screen .sheet')!.getBoundingClientRect();
      const start = document.querySelector('#btn-start')!.getBoundingClientRect();
      return {
        documentScrolls: document.documentElement.scrollHeight > window.innerHeight,
        sheetFits: sheet.top >= 0 && sheet.bottom <= window.innerHeight,
        startFits: start.bottom <= window.innerHeight,
      };
    });
    expect(fit).toEqual({ documentScrolls: false, sheetFits: true, startFits: true });

    await page.locator('#start-modes button[data-mode="zen"]').click();
    expect(await page.evaluate(() => localStorage.getItem('terrapin.mode'))).toBe('zen');
    await expect(page.locator('#start-modes button[data-mode="zen"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('#start-levels button[data-zen-level]')).toHaveCount(3);
    await expect(page.locator('#start-levels button[data-zen-level="easy"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('#start-hint')).toContainText('Names on the globe and on the flag');
    await expect(page.locator('#start-hint')).toContainText('Progress saved');
    await noAxeViolations(page);

    await page.locator('#start-levels button[data-zen-level="normal"]').click();
    await expect(page.locator('#start-hint')).toContainText('Flag with the country name');
    await page.locator('#start-levels button[data-zen-level="hard"]').click();
    await expect(page.locator('#start-hint')).toContainText('Flag only');

    await page.reload();
    await expect(page.locator('#loader')).toHaveCount(0);
    await expect(page.locator('#start-modes button[data-mode="zen"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // A share link is always Speedrun, even when Zen was remembered.
    await page.goto('/?seed=e2e-share-mode&level=easy');
    await expect(page.locator('#loader')).toHaveCount(0);
    await expect(page.locator('#start-modes button[data-mode="speedrun"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // The same remembered Zen mode on the smallest phone: no sideways scroll and Start reachable.
    await page.goto('/');
    await page.setViewportSize({ width: 320, height: 640 });
    await page.reload();
    await expect(page.locator('#loader')).toHaveCount(0);
    await expect(page.locator('#start-modes button[data-mode="zen"]')).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.locator('#btn-start').scrollIntoViewIfNeeded();
    const start = await page.locator('#btn-start').boundingBox();
    expect(start).toBeTruthy();
    expect(start!.x).toBeGreaterThanOrEqual(0);
    expect(start!.x + start!.width).toBeLessThanOrEqual(320);
    await noAxeViolations(page);
  });
});

test.describe('zen play', () => {
  test('loads only when chosen, then plays, resumes with the same order, and never touches speedrun records', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem('terrapin.mode', 'zen');
      const w = window as unknown as Record<string, unknown>;
      w.__audioContexts = 0;
      const Ctor = window.AudioContext;
      if (Ctor) {
        w.AudioContext = class extends Ctor {
          constructor(...args: ConstructorParameters<typeof AudioContext>) {
            super(...args);
            w.__audioContexts = (w.__audioContexts as number) + 1;
          }
        };
      }
    });
    await page.goto('/');
    await expect(page.locator('#loader')).toHaveCount(0);

    const before = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map((entry) => entry.name)
        .filter((url) => /zen\/|play-/.test(url)),
    );
    expect(before).toEqual([]);

    await openZen(page);
    const fresh = await state(page);
    expect(fresh.region).toBe('europe');
    expect(fresh.level).toBe('easy');
    expect(fresh.extras).toEqual([...DEFAULT_EXTRAS]);
    expect(fresh.total).toBe(EUROPE.length);
    expect(fresh.index).toBe(0);
    expect(fresh.next).toBe(fresh.order[0]);
    await expect(page.locator('#zen-count')).toHaveText(`0 / ${EUROPE.length}`);
    await expect(page.locator('#zen-current-pin')).toBeVisible();
    await expect(page.locator('#zen-timer')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __audioContexts: number }).__audioContexts)).toBe(0);
    await noAxeViolations(page);

    const after = await page.evaluate(() =>
      performance.getEntriesByType('resource').map((entry) => entry.name),
    );
    expect(after.some((url) => url.includes('/zen/height.webp'))).toBe(true);
    expect(after.some((url) => url.includes('/zen/normal.webp'))).toBe(true);
    expect(after.some((url) => url.includes('/zen/paint.webp'))).toBe(true);
    expect(after.some((url) => url.includes('/zen/cork-albedo.webp'))).toBe(true);
    expect(after.some((url) => url.includes('/zen/cork-normal.webp'))).toBe(true);

    // Correct placement: the count, a pin, the paint and the saved progress all advance.
    const first = fresh.order[0];
    await commitCode(page, first);
    await expect.poll(() => state(page).then((s) => s.index)).toBe(1);
    await expect(page.locator('#zen-count')).toHaveText(`1 / ${EUROPE.length}`);
    await expect(page.locator('#zen-pins .pin')).toHaveCount(1);
    await expect.poll(() => state(page).then((s) => s.painted)).toBe(1);
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __audioContexts: number }).__audioContexts))
      .toBeGreaterThanOrEqual(1);
    const placedProgress = await page.evaluate((key) => {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as { placed: { code: string }[] }) : null;
    }, ZEN_KEY);
    expect(placedProgress?.placed.map((p) => p.code)).toEqual([first]);
    const storedKeys = await page.evaluate(() => Object.keys(localStorage));
    expect(storedKeys.some((key) => key.startsWith('terrapin.best'))).toBe(false);
    expect(storedKeys.some((key) => key.startsWith('terrapin.stats'))).toBe(false);

    // Wrong placement: no penalty, no counter, no pin; a gentle sentence names the place.
    const expected = (await state(page)).next!;
    const wrong = fresh.order.find((code) => code !== expected)!;
    const wrongPoint = interior(wrong);
    await setView(page, wrongPoint.lon, wrongPoint.lat);
    await page.keyboard.press('Space');
    await expect(page.locator('#zen-status')).toContainText(`That's ${nameOf.get(wrong)}`);
    expect((await state(page)).index).toBe(1);
    expect((await state(page)).painted).toBe(1);
    await expect(page.locator('#zen-pins .pin')).toHaveCount(1);

    const nextBefore = (await state(page)).next;
    await backToMenu(page);

    // Starting again continues the same run, from the same remaining flag.
    await openZen(page);
    await expect(page.locator('#zen-count')).toHaveText(`1 / ${EUROPE.length}`);
    await expect(page.locator('#zen-pins .pin')).toHaveCount(1);
    await expect.poll(() => state(page).then((s) => s.painted)).toBe(1);
    expect((await state(page)).next).toBe(nextBefore);

    // A reload restores the painted country, the planted pin and the same order.
    await page.reload();
    await expect(page.locator('#loader')).toHaveCount(0);
    await openZen(page);
    await expect(page.locator('#zen-count')).toHaveText(`1 / ${EUROPE.length}`);
    await expect(page.locator('#zen-pins .pin')).toHaveCount(1);
    await expect.poll(() => state(page).then((s) => s.painted)).toBe(1);
    expect((await state(page)).next).toBe(nextBefore);

    // Start over asks first, and only then clears the run.
    await page.locator('#zen-restart').click();
    await expect(page.locator('#zen-reset-dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Keep painting' }).click();
    await expect(page.locator('#zen-reset-dialog')).toBeHidden();
    await expect(page.locator('#zen-count')).toHaveText(`1 / ${EUROPE.length}`);
    await page.locator('#zen-restart').click();
    const resetDialog = page.locator('#zen-reset-dialog');
    await resetDialog.getByRole('button', { name: 'Start over', exact: true }).click();
    await expect(page.locator('#zen-reset-dialog')).toBeHidden();
    await expect(page.locator('#zen-count')).toHaveText(`0 / ${EUROPE.length}`);
    await expect(page.locator('#zen-pins .pin')).toHaveCount(0);
    expect((await state(page)).index).toBe(0);
    expect((await state(page)).painted).toBe(0);
    const cleared = await page.evaluate((key) => {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as { placed: unknown[] }).placed.length : 0;
    }, ZEN_KEY);
    expect(cleared).toBe(0);

    // Mute is remembered and the label swaps; this is the only sound control.
    await expect(page.locator('#zen-mute')).toHaveAttribute('aria-pressed', 'false');
    await page.locator('#zen-mute').click();
    await expect(page.locator('#zen-mute')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => localStorage.getItem('terrapin.zen.muted'))).toBe('1');
    await page.locator('#zen-mute').click();
    expect(await page.evaluate(() => localStorage.getItem('terrapin.zen.muted'))).toBe('0');
  });

  test('follows World view extras and Crimea, and never asks for an extra that is off', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem('terrapin.mode', 'zen');
      localStorage.setItem('terrapin.extras', 'xk');
      localStorage.setItem('terrapin.crimea', 'russia');
    });
    await page.goto('/');
    await openZen(page);
    const worldView = await state(page);
    expect(worldView.extras).toEqual(['XK']);
    expect(worldView.crimea).toBe('russia');
    expect(worldView.total).toBe(activeCodes('europe', ['XK']).length);
    expect(worldView.order).toContain('XK');
    expect(worldView.order).not.toContain('VA');
    await noAxeViolations(page);
    await backToMenu(page);
  });

  test('writes country names on the globe for Easy only', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem('terrapin.mode', 'zen');
    });
    await page.goto('/');
    await expect(page.locator('#loader')).toHaveCount(0);
    await openZen(page);
    expect((await state(page)).level).toBe('easy');
    await expect.poll(() => page.locator('#zen-root .country-label:visible').count()).toBeGreaterThan(0);
    await backToMenu(page);

    await page.locator('#start-levels button[data-zen-level="hard"]').click();
    await openZen(page);
    expect((await state(page)).level).toBe('hard');
    await expect(page.locator('#zen-root .country-label')).toHaveCount(0);
    await backToMenu(page);
  });

  test('reduced motion places the flag without the wobble', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      localStorage.setItem('terrapin.mode', 'zen');
    });
    await page.goto('/');
    await openZen(page);
    const run = await state(page);
    await commitCode(page, run.order[0]);
    await expect.poll(() => state(page).then((s) => s.index)).toBe(1);
    await expect(page.locator('#zen-pins .pin.wobble')).toHaveCount(0);
    await expect(page.locator('#zen-pins .pin')).toHaveCount(1);
    await backToMenu(page);
  });

  test('finishes calmly over the painted globe with Back to menu and Start over, no share card', async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const order = shuffle([...EUROPE].sort(), 'e2e-zen-finish');
    const placed = order.slice(0, -1).map((code) => {
      const point = interior(code);
      return { code, pin: [point.lon, point.lat] };
    });
    await page.goto('/');
    await page.evaluate(
      ({ key, data }) => {
        localStorage.clear();
        localStorage.setItem('terrapin.mode', 'zen');
        localStorage.setItem('terrapin.zen.progressMigrated', '1');
        localStorage.setItem(key, JSON.stringify(data));
      },
      {
        key: ZEN_NORMAL_KEY,
        data: { v: 1, region: 'europe', level: 'normal', extras: [...DEFAULT_EXTRAS], order, placed },
      },
    );
    await page.reload();
    await expect(page.locator('#loader')).toHaveCount(0);
    await page.locator('#start-levels button[data-zen-level="normal"]').click();
    await openZen(page);
    await expect(page.locator('#zen-count')).toHaveText(`${order.length - 1} / ${EUROPE.length}`);
    expect((await state(page)).painted).toBe(order.length - 1);

    await commitCode(page, order[order.length - 1]);
    await expect(page.locator('#zen-end')).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('#zen-end')).toContainText(`${EUROPE.length} flags`);
    const end = page.locator('#zen-end');
    await expect(end.getByRole('button', { name: 'Back to menu' })).toBeVisible();
    await expect(end.getByRole('button', { name: 'Start over', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Share/ })).toHaveCount(0);
    await expect(page.locator('#zen-pins .pin')).toHaveCount(EUROPE.length);
    const finished = await state(page);
    expect(finished.finished).toBe(true);
    expect(finished.index).toBe(EUROPE.length);
    expect(finished.painted).toBe(EUROPE.length);
    await noAxeViolations(page);

    await page.locator('#zen-end-menu').click();
    await expect(page.locator('#zen-root')).toHaveCount(0);
    await expect(page.locator('#start-screen')).toBeVisible();
    await expect(page.locator('#start-modes button[data-mode="zen"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('a load failure returns to the menu with a message and leaves Speedrun working', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('terrapin.mode', 'zen');
    });
    await page.route('**/zen/*.webp', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      await route.fulfill({ status: 500, body: 'no' });
    });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/');
    await expect(page.locator('#loader')).toHaveCount(0);
    await page.locator('#btn-start').click();
    await expect(page.locator('#zen-loading')).toBeVisible();
    await expect(page.locator('#start-screen')).toBeVisible({ timeout: 90_000 });
    await expect(page.locator('#start-notice')).toContainText('Zen could not load');
    await expect(page.locator('#zen-root')).toHaveCount(0);

    await page.locator('#start-modes button[data-mode="speedrun"]').click();
    await page.locator('#btn-start').click();
    await expect(page.locator('#hud')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('repeated Zen starts leave no mounted session or listeners behind', async ({ page }) => {
    test.setTimeout(300_000);
    await page.addInitScript(() => {
      localStorage.setItem('terrapin.mode', 'zen');
    });
    await page.goto('/');
    for (let i = 0; i < 4; i++) {
      await openZen(page);
      expect(await page.evaluate(() => (window as unknown as { __zenSessions: number }).__zenSessions)).toBe(1);
      await backToMenu(page);
      expect(await page.evaluate(() => (window as unknown as { __zenSessions: number }).__zenSessions)).toBe(0);
      expect(await page.locator('#zen-root').count()).toBe(0);
    }

    await page.locator('#start-modes button[data-mode="speedrun"]').click();
    await page.locator('#btn-start').click();
    await expect(page.locator('#hud')).toBeVisible();
    expect(await page.evaluate(() => !!window.__terrapin)).toBe(true);
  });
});

test('zen start button says Continue when a saved run exists', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('terrapin.mode', 'zen'));
  await page.goto('/');
  await expect(page.locator('#btn-start')).toHaveText('Start');
  await page.evaluate(() => {
    const placed = [{ code: 'FR', pin: [2, 47] }];
    localStorage.setItem(
      'terrapin.zen.progress.europe.easy.va-ps-xk-tw',
      JSON.stringify({
        v: 1,
        region: 'europe',
        level: 'easy',
        extras: ['VA', 'PS', 'XK', 'TW'],
        order: ['FR', 'DE'],
        placed,
      }),
    );
  });
  await page.reload();
  await expect(page.locator('#btn-start')).toHaveText('Continue');
});
