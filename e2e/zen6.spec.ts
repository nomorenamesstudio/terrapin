// Visual regressions found on a phone: far-side ids leaking over the horizon,
// microstates hidden under their host's terrain, and tiny islands reading as sea.
// These read the actual screen-space id pass, so they prove what the paint and
// borders use rather than just the CPU geometry.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import type { LonLat, WorldData } from '../src/types';

const world: WorldData = JSON.parse(readFileSync('public/data/world.json', 'utf8'));
const idOf = (code: string): number => world.countries.findIndex((c) => c.code === code) + 1;

type ZenDebug = {
  setView(v: { lon: number; lat: number; zoom: number }): void;
  project(p: LonLat): { x: number; y: number; visible: boolean };
  idGrid(cols: number, rows: number, box?: { x: number; y: number; w: number; h: number }): number[];
};

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });

async function settle(page: Page, ms = 300): Promise<void> {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  if (ms > 0) await page.waitForTimeout(ms);
}

async function bootZen(
  page: Page,
  opts: { region?: string; extras?: string; progress?: unknown } = {},
): Promise<void> {
  const region = opts.region ?? 'europe';
  const extras = opts.extras ?? '';
  await page.goto('/');
  await page.evaluate(
    ({ region, extras, progress }) => {
      localStorage.clear();
      localStorage.setItem('terrapin.mode', 'zen');
      localStorage.setItem('terrapin.zen.progressMigrated', '1');
      localStorage.setItem('terrapin.region', region);
      if (extras) localStorage.setItem('terrapin.extras', extras);
      else localStorage.removeItem('terrapin.extras');
      if (progress) {
        const extrasKey = extras ? extras.split(',').sort().join('-') : 'none';
        localStorage.setItem(
          `terrapin.zen.progress.${region}.normal.${extrasKey}`,
          JSON.stringify(progress),
        );
      }
    },
    { region, extras, progress: opts.progress ?? null },
  );
  await page.reload();
  await expect(page.locator('#loader')).toHaveCount(0, { timeout: 180_000 });
  // The old Easy, now Normal: flag names but no labels over the visual checks.
  await page.locator('#start-levels button[data-zen-level="normal"]').click();
  await page.locator('#btn-start').click();
  await expect(page.locator('#zen-root')).toBeVisible({ timeout: 90_000 });
  await page.waitForFunction(() => !!(window as unknown as { __zen?: unknown }).__zen);
  await settle(page, 900);
}

async function setView(page: Page, lon: number, lat: number, zoom: number): Promise<void> {
  await page.evaluate(
    ([lo, la, z]) =>
      (window as unknown as { __zen: ZenDebug }).__zen.setView({ lon: lo, lat: la, zoom: z }),
    [lon, lat, zoom] as const,
  );
  await settle(page, 350);
}

async function idGrid(
  page: Page,
  cols: number,
  rows: number,
  box?: { x: number; y: number; w: number; h: number },
): Promise<number[]> {
  return page.evaluate(
    ([c, r, b]) =>
      (window as unknown as { __zen: ZenDebug }).__zen.idGrid(
        c,
        r,
        b as { x: number; y: number; w: number; h: number } | undefined,
      ),
    [cols, rows, box] as const,
  );
}

test.describe('zen horizon and microstates', () => {
  test('far-side borders and paint never reach the near side', async ({ page }) => {
    test.setTimeout(240_000);
    await bootZen(page);
    for (const [lon, lat] of [
      [-80, 10],
      [-122, 46.5],
    ] as const) {
      await setView(page, lon, lat, 2.2);
      const ids = await idGrid(page, 120, 260);
      // Low-lying far-side countries with no near-side territory. A mountainous
      // country can legitimately peek a pixel over the limb; these cannot.
      for (const code of ['BY', 'LT', 'LV'])
        expect(ids.includes(idOf(code)), `${code} leaked at ${lon},${lat}`).toBe(false);
      // Sanity: the near side still has plenty of countries, so this is not a blank pass.
      expect(ids.filter((id) => id > 0).length).toBeGreaterThan(500);
    }
  });

  test('every playable microstate stays visible over its host from several views', async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const micro = ['MT', 'MC', 'VA', 'SM', 'LI', 'AD', 'SG', 'MV', 'TV'];
    const at: Record<string, LonLat> = {
      MT: [14.44, 35.9],
      MC: [7.42, 43.73],
      VA: [12.453, 41.903],
      SM: [12.46, 43.94],
      LI: [9.55, 47.15],
      AD: [1.6, 42.55],
      SG: [103.82, 1.35],
      MV: [73.51, 4.18],
      TV: [179.19, -8.54],
    };
    const order = [...micro, 'FR'];
    const progress = {
      v: 1,
      region: 'world',
      level: 'normal',
      extras: ['VA'],
      order,
      placed: micro.map((code) => ({ code, pin: at[code] })),
    };
    await bootZen(page, { region: 'world', extras: 'va', progress });
    // Hosted states are the ones terrain used to cover; the sea ones are checked too.
    const hosted = new Set(['MC', 'VA', 'SM', 'LI', 'AD']);
    for (const code of micro) {
      for (const [dlon, dlat] of [
        [0, 0],
        [0.02, 0],
        [-0.02, 0],
      ] as const) {
        await setView(page, at[code][0] + dlon, at[code][1] + dlat, 0.12);
        const ids = await idGrid(page, 9, 9, { x: 183, y: 410, w: 24, h: 24 });
        const hits = ids.filter((id) => id === idOf(code)).length;
        expect(hits, `${code} at offset ${dlon},${dlat}`).toBeGreaterThanOrEqual(
          hosted.has(code) ? 40 : 25,
        );
      }
    }
  });

  test('tiny island states read as cork land, not sea, before paint', async ({ page }) => {
    test.setTimeout(240_000);
    await bootZen(page, { region: 'world' });
    await page.addStyleTag({ content: '#zen-pins,#zen-dot{display:none!important}' });
    const islands: [string, number, number][] = [
      ['MT', 14.44, 35.9],
      ['SG', 103.82, 1.35],
      ['MV', 73.51, 4.18],
      ['TV', 179.19, -8.54],
    ];
    const mean = async (x: number, y: number): Promise<number[]> => {
      const shot = await page.screenshot({
        clip: { x: Math.round(x) - 3, y: Math.round(y) - 3, width: 7, height: 7 },
      });
      const stats = await sharp(shot).stats();
      return stats.channels.slice(0, 3).map((channel) => channel.mean);
    };
    for (const [code, lon, lat] of islands) {
      await setView(page, lon, lat, 0.12);
      const land = await mean(195, 422);
      let sea: number[] | null = null;
      for (const [dx, dy] of [
        [0, -0.7],
        [0, 0.7],
        [0.7, 0],
        [-0.7, 0],
        [0, -1],
        [0, 1],
      ]) {
        const p = await page.evaluate(
          ([lo, la]) =>
            (window as unknown as { __zen: ZenDebug }).__zen.project([lo, la]),
          [lon + dx, lat + dy] as const,
        );
        if (p.visible && p.x > 20 && p.x < 370 && p.y > 180 && p.y < 660) {
          sea = await mean(p.x, p.y);
          break;
        }
      }
      expect(sea, `${code} has no visible sea reference`).not.toBeNull();
      // Land is warm cork; the sea is blue. If the height map misses the island the
      // centre becomes sea blue and this fails.
      expect(land[0], `${code} land is not warm`).toBeGreaterThan(land[2] + 15);
      expect(sea![2], `${code} sea is not blue`).toBeGreaterThan(sea![0] + 15);
      expect(
        Math.hypot(land[0] - sea![0], land[1] - sea![1], land[2] - sea![2]),
        `${code} land and sea look alike`,
      ).toBeGreaterThan(50);
    }
  });
});
