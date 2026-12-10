import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { countryAt, regionWorld } from '../src/data/hitTest';
import { shuffle } from '../src/game/rng';
import { formatTime } from '../src/game/run';
import { DEFAULT_EXTRAS, activeCodes } from '../src/worldview';
import type { LonLat, WorldData } from '../src/types';

const SEED = 'e2e-share';
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__terrapinCountMs = 0;
  });
});
const world: WorldData = JSON.parse(readFileSync('public/data/world.json', 'utf8'));
const EUROPE = activeCodes('europe', DEFAULT_EXTRAS);
const easy = regionWorld(world, new Set(EUROPE), true);
const order = shuffle([...EUROPE].sort(), SEED);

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

/** One ocean miss (so the replay carries a +2 s penalty), then all default Europe flags. */
async function fullRun(page: Page): Promise<{ totalMs: number; seed: string }> {
  await page.goto(`/?seed=${SEED}&level=easy`);
  await page.getByRole('button', { name: 'Start' }).click();
  await page.evaluate(() => window.__terrapin.setView({ lon: -30, lat: 45, zoom: 1.5 }));
  await page.keyboard.press('Space');
  await expect
    .poll(() => page.evaluate(() => window.__terrapin.state().penaltyMs))
    .toBe(2000);
  for (const code of order) await commitOne(page, code);
  await expect(page.locator('#end-screen')).toBeVisible();
  const state = await page.evaluate(() => window.__terrapin.state());
  return { totalMs: state.finishedMs, seed: state.seed };
}

test('Watch replay plays the run back in real time and ends with all flags planted at the same time', async ({
  page,
}) => {
  test.setTimeout(300_000); // a full run plus a real-time playback of it
  const { totalMs } = await fullRun(page);
  const endTime = formatTime(totalMs);

  await page.getByRole('button', { name: 'Watch replay' }).click();
  await expect(page.locator('#end-screen')).toBeHidden();
  await expect(page.locator('#hud')).toBeVisible();
  expect(await page.evaluate(() => window.__terrapin.state().playing)).toBe(true);
  await expect(page.getByRole('button', { name: 'Stop replay' })).toBeVisible();

  // the playback HUD is accessible too
  const playbackAxe = await new AxeBuilder({ page }).analyze();
  expect(playbackAxe.violations).toEqual([]);

  // input during playback must not commit: the replay's own progress is untouched
  await page.keyboard.press('Space');
  await page.evaluate(() => window.__terrapin.setView({ lon: -30, lat: 45, zoom: 1.5 }));

  // the replay runs in real time and ends on the exact recorded time
  await expect(page.locator('#end-screen')).toBeVisible({ timeout: 90_000 });
  expect(await page.evaluate(() => window.__terrapin.state().playing)).toBe(false);
  await expect(page.locator('#end-screen')).toContainText(endTime);
  await expect(page.locator('#pins .pin')).toHaveCount(order.length);
  expect(await page.evaluate(() => window.__terrapin.state().index)).toBe(order.length);
});

test('Stop returns to the end screen with the finished globe; Play again leaves nothing running', async ({
  page,
}) => {
  test.setTimeout(300_000); // a full run plus the start of a playback
  const { totalMs } = await fullRun(page);
  const endTime = formatTime(totalMs);

  await page.getByRole('button', { name: 'Watch replay' }).click();
  await expect(page.locator('#hud')).toBeVisible();
  await page.getByRole('button', { name: 'Stop replay' }).click();

  await expect(page.locator('#end-screen')).toBeVisible();
  await expect(page.locator('#end-screen')).toContainText(endTime);
  await expect(page.locator('#pins .pin')).toHaveCount(order.length);
  expect(await page.evaluate(() => window.__terrapin.state().playing)).toBe(false);

  await page.getByRole('button', { name: 'Play again' }).click();
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().pendingFrame)).toBe(false);
  const state = await page.evaluate(() => window.__terrapin.state());
  expect(state.playing).toBe(false);
  expect(state.index).toBe(0);
});

test('Share hands the image file to navigator.share; a cancelled sheet is not an error', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__shareMode = 'ok';
    w.__shared = [];
    Object.defineProperty(navigator, 'canShare', {
      // Like Safari, refuse a detached call (canShare read into a variable, called without navigator).
      value: function (this: unknown, data: ShareData) {
        if (this !== navigator) throw new TypeError('Illegal invocation');
        return Array.isArray(data?.files) && data.files.length === 1;
      },
      configurable: true,
    });
    Object.defineProperty(navigator, 'share', {
      value: (data: ShareData) => {
        if (w.__shareMode === 'abort') return Promise.reject(new DOMException('cancelled', 'AbortError'));
        (w.__shared as unknown[]).push({
          files: data.files?.length ?? 0,
          type: data.files?.[0]?.type ?? '',
          text: data.text ?? '',
        });
        return Promise.resolve();
      },
      configurable: true,
    });
  });
  await fullRun(page);
  let downloads = 0;
  page.on('download', () => {
    downloads += 1;
  });

  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__shareMode = 'abort';
  });
  await page.locator('#btn-end-share').click();
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().shareReady)).toBe(true);
  await page.locator('#btn-share-go').click();
  await page.waitForTimeout(300);
  await expect(page.locator('#btn-share-go')).toHaveText(/Share/);
  expect(downloads).toBe(0);

  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__shareMode = 'ok';
  });
  await page.locator('#btn-share-go').click();
  await expect(page.locator('#btn-share-go')).toHaveText('Shared');
  const shared = await page.evaluate(
    () => (window as unknown as { __shared: { files: number; type: string; text: string }[] }).__shared,
  );
  expect(shared).toHaveLength(1);
  expect(shared[0].files).toBe(1);
  expect(shared[0].type).toBe('image/png');
  expect(shared[0].text).toBe(''); // the image only: no run link rides along
  expect(downloads).toBe(0);
});

test('Share downloads a 1080x1920 PNG when file sharing is missing', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
  });
  await fullRun(page);

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btn-end-share').click();
  await page.locator('#btn-share-go').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.png$/);
  const path = await download.path();
  expect(path).toBeTruthy();
  const meta = await sharp(path!).metadata();
  expect(meta.format).toBe('png');
  expect(meta.width).toBe(1080);
  expect(meta.height).toBe(1920);

  await expect(page.locator('#btn-share-go')).toHaveText('Image saved');
});

test('the share dialog keeps the card 9:16 and fits a phone at 390x844 and 375x667', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await fullRun(page);
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 375, height: 667 },
  ]) {
    await page.setViewportSize(viewport);
    await page.locator('#btn-end-share').click();
    await expect(page.locator('#btn-share-go')).toBeEnabled({ timeout: 180_000 });
    const box = await page.evaluate(() => {
      const rect = (sel: string) => {
        const r = document.querySelector(sel)!.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom };
      };
      return {
        viewport: { w: innerWidth, h: innerHeight },
        dialog: rect('#share-dialog'),
        preview: rect('.share-preview'),
        theme: rect('#share-theme'),
        style: rect('#share-style'),
        go: rect('#btn-share-go'),
        close: rect('#btn-share-close'),
      };
    });
    const { dialog, preview, theme, style, go, close, viewport: vp } = box;
    expect(Math.abs(preview.w / preview.h - 9 / 16)).toBeLessThan(0.01);
    expect(dialog.x).toBeGreaterThanOrEqual(0);
    expect(dialog.y).toBeGreaterThanOrEqual(0);
    expect(dialog.x + dialog.w).toBeLessThanOrEqual(vp.w + 0.5);
    expect(dialog.y + dialog.h).toBeLessThanOrEqual(vp.h + 0.5);
    expect(preview.bottom).toBeLessThanOrEqual(theme.y + 0.5);
    expect(theme.bottom).toBeLessThanOrEqual(style.y + 0.5);
    expect(style.bottom).toBeLessThanOrEqual(go.y + 0.5);
    expect(go.bottom).toBeLessThanOrEqual(close.y + 0.5);
    await page.locator('#btn-share-close').click();
  }
});

test('the share card look can be set to Light, Low-poly and Cork, with a preview, and only the theme is remembered', async ({
  page,
}) => {
  test.setTimeout(300_000); // Cork loads on first use
  await fullRun(page);
  await page.locator('#btn-end-share').click();
  const preview = page.locator('#share-preview');
  await expect(preview).toHaveAttribute('src', /^blob:/);
  const corner = async (): Promise<number[]> =>
    page.evaluate(async () => {
      const img = document.querySelector<HTMLImageElement>('#share-preview')!;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const x = c.getContext('2d')!;
      x.drawImage(img, 0, 0);
      return [...x.getImageData(20, c.height - 20, 1, 1).data.slice(0, 3)];
    });
  const dark = await corner();
  expect(Math.max(...dark)).toBeLessThan(40); // dark card background

  // The card starts as the live style, which was Atlas for this run.
  await expect(page.locator('#share-style [data-style="atlas"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  const before = await preview.getAttribute('src');
  await page.locator('#share-theme [data-theme="light"]').click();
  await page.locator('#share-style [data-style="lowpoly"]').click();
  await expect(preview).not.toHaveAttribute('src', before!);
  await expect(page.locator('#btn-share-go')).toBeEnabled();
  expect(Math.min(...(await corner()))).toBeGreaterThan(180); // light card background
  expect(await page.evaluate(() => localStorage.getItem('terrapin.cardLook'))).toBe('light');
  await expect(page.locator('#share-theme [data-theme="light"]')).toHaveAttribute('aria-pressed', 'true');

  // Cork is not loaded for this Atlas run: it loads for the card while Share waits.
  const lowpoly = await preview.getAttribute('src');
  await page.locator('#share-style [data-style="cork"]').click();
  await expect(page.locator('#btn-share-go')).toBeDisabled();
  await expect(preview).not.toHaveAttribute('src', lowpoly!, { timeout: 180_000 });
  await expect(page.locator('#btn-share-go')).toBeEnabled({ timeout: 180_000 });
  await expect(page.locator('#share-style [data-style="cork"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await page.evaluate(() => localStorage.getItem('terrapin.cardLook'))).toBe('light');
});
