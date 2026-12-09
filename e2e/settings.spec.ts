import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { countryAt, regionWorld } from '../src/data/hitTest';
import { shuffle } from '../src/game/rng';
import { DEFAULT_EXTRAS, activeCodes } from '../src/worldview';
import type { LonLat, WorldData } from '../src/types';

const VERSION = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
const SEED = 'e2e-settings';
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

async function noAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

async function resetSettings(page: Page): Promise<void> {
  await page.goto(`/?seed=${SEED}&level=easy`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('#loader')).toHaveCount(0);
}

test('the cog opens settings as its own screen: back/Escape close it, focus returns, map sources and footer show, start still fits 390x844', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await resetSettings(page);

  // Footer: pink heart with a label, the studio link, the injected package version.
  const credit = page.locator('#start-credit');
  await expect(credit).toContainText('Made with');
  await expect(credit).toContainText(`v${VERSION}`);
  await expect(credit.getByRole('img', { name: 'love' })).toBeVisible();
  const studio = credit.getByRole('link', { name: 'No More Names Studio' });
  await expect(studio).toHaveAttribute('href', 'https://nomorenames.studio');
  await expect(studio).toHaveAttribute('target', '_blank');
  await expect(studio).toHaveAttribute('rel', /noopener/);

  const fit = await page.evaluate(() => {
    const sheet = document.querySelector('#start-screen .sheet')!.getBoundingClientRect();
    const creditEl = document.querySelector('#start-credit')!.getBoundingClientRect();
    return {
      documentScrolls: document.documentElement.scrollHeight > window.innerHeight,
      bodyScrolls: document.body.scrollHeight > window.innerHeight,
      sheetFits: sheet.top >= 0 && sheet.bottom <= window.innerHeight,
      creditFits: creditEl.bottom <= window.innerHeight,
    };
  });
  expect(fit).toEqual({
    documentScrolls: false,
    bodyScrolls: false,
    sheetFits: true,
    creditFits: true,
  });

  // The cog is in the top right; the top left stays free for statistics.
  const cog = page.getByRole('button', { name: 'Settings' });
  await expect(cog).toBeVisible();
  const box = await cog.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.x).toBeGreaterThan(390 * 0.75);
  expect(box!.y).toBeLessThan(80);
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(await page.locator('#start-screen .top-left').count()).toBe(0);

  await cog.click();
  const settings = page.locator('#settings-screen');
  await expect(settings).toBeVisible();
  await expect(settings).toContainText('Settings');
  await expect(settings).toContainText('World view');
  await expect(settings).toContainText('About the map');
  await expect(settings).toContainText('Natural Earth');
  await expect(settings).toContainText('NASA Blue Marble');
  await expect(settings).toContainText('flag-icons');
  await expect(settings).toContainText('Phosphor');
  await expect(settings).toContainText('Fraunces');
  await expect(settings).toContainText('193 UN members');
  await expect(settings).toContainText('UN members');
  await expect(settings).toContainText('Vatican City, Palestine, Kosovo and Taiwan');
  await expect(settings).toContainText('Crimea is drawn as Ukraine');
  await expect(settings).toContainText(`v${VERSION}`);
  await expect(page.locator('#start-screen')).toHaveAttribute('inert', '');
  await expect(settings.getByRole('button', { name: /Back/ })).toBeFocused();
  await noAxeViolations(page);

  // Choices persist.
  await settings.getByRole('button', { name: 'Low-poly', exact: true }).click();
  expect(await page.evaluate(() => localStorage.getItem('terrapin.globeStyle'))).toBe('lowpoly');
  await settings.getByRole('button', { name: 'Light', exact: true }).click();
  expect(await page.evaluate(() => localStorage.getItem('terrapin.theme'))).toBe('light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await settings.getByRole('button', { name: 'Dark', exact: true }).click();
  await settings.getByRole('button', { name: 'Atlas', exact: true }).click();
  expect(await page.evaluate(() => localStorage.getItem('terrapin.globeStyle'))).toBe('atlas');

  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await expect(cog).toBeFocused();
  await expect(page.locator('#start-screen')).not.toHaveAttribute('inert', '');
});

test('World view checkboxes and the Crimea radio apply live, persist, and keep their own stats', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await resetSettings(page);
  const state = () => page.evaluate(() => window.__terrapin.state());
  expect((await state()).total).toBe(EUROPE.length);
  await expect(page.locator('#start-foot')).toContainText(`Europe, ${EUROPE.length} flags`);

  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.locator('#settings-screen');
  for (const label of ['Vatican City', 'Palestine', 'Kosovo', 'Taiwan'])
    await expect(settings.getByLabel(label)).not.toBeChecked();
  await expect(settings.getByRole('radio', { name: 'Ukraine' })).toBeChecked();
  await expect(settings.getByRole('radio', { name: 'Russia' })).not.toBeChecked();

  await settings.getByLabel('Vatican City').check();
  await settings.getByLabel('Kosovo').check();
  const withBoth = activeCodes('europe', ['VA', 'XK']).length;
  expect((await state()).total).toBe(withBoth);
  await page.keyboard.press('Escape');
  await expect(page.locator('#start-foot')).toContainText(`Europe, ${withBoth} flags`);

  await page.reload();
  await expect(page.locator('#loader')).toHaveCount(0);
  expect((await state()).total).toBe(withBoth);
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.locator('#settings-screen').getByLabel('Vatican City')).toBeChecked();
  await expect(page.locator('#settings-screen').getByLabel('Kosovo')).toBeChecked();

  await page.locator('#settings-screen').getByLabel('Vatican City').uncheck();
  await page.locator('#settings-screen').getByLabel('Kosovo').uncheck();
  await page.locator('#settings-screen').getByRole('radio', { name: 'Russia' }).check();
  await expect.poll(async () => (await state()).crimea).toBe('russia');
  expect(await page.evaluate(() => localStorage.getItem('terrapin.crimea'))).toBe('russia');
  await page.keyboard.press('Escape');
  await expect(page.locator('#start-foot')).toContainText(`Europe, ${EUROPE.length} flags`);

  // A new region uses the same extras set; Asia has the other two extras.
  await page.getByRole('button', { name: 'Asia & Oceania', exact: true }).click();
  const asiaDefault = activeCodes('asia', DEFAULT_EXTRAS).length;
  expect((await state()).total).toBe(asiaDefault);
});

test('a share link applies validated extras to that visit only and never saves them', async ({
  page,
}) => {
  await resetSettings(page);
  const expected = activeCodes('europe', ['VA', 'XK']).length;
  await page.goto('/?extras=va,xk&level=easy');
  await expect(page.locator('#loader')).toHaveCount(0);
  expect((await page.evaluate(() => window.__terrapin.state())).total).toBe(expected);
  expect((await page.evaluate(() => window.__terrapin.state())).extras.sort()).toEqual([
    'VA',
    'XK',
  ]);
  await expect(page.locator('#start-foot')).toContainText(`Europe, ${expected} flags`);
  expect(await page.evaluate(() => localStorage.getItem('terrapin.extras'))).toBeNull();

  // Bad link values are dropped, never become HTML, and leave the default set.
  await page.goto('/?extras=' + encodeURIComponent('<img src=x onerror=alert(1)>,ps'));
  await expect(page.locator('#loader')).toHaveCount(0);
  expect((await page.evaluate(() => window.__terrapin.state())).extras).toEqual(['PS']);
  expect(await page.locator('img[src="x"]').count()).toBe(0);

  // Reloading without the parameter returns to the saved (default) set.
  await page.goto('/?level=easy');
  await expect(page.locator('#loader')).toHaveCount(0);
  expect((await page.evaluate(() => window.__terrapin.state())).total).toBe(EUROPE.length);
  expect((await page.evaluate(() => window.__terrapin.state())).extras).toEqual([]);
});

test('Theme System follows prefers-color-scheme live; Light and Dark persist across reloads', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await resetSettings(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.locator('#settings-screen');
  await settings.getByRole('button', { name: 'Light', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' }); // an explicit Light ignores the system
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  await settings.getByRole('button', { name: 'System', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.reload();
  await expect(page.locator('#loader')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  // An explicit Light is remembered through a reload and a different system setting.
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('#settings-screen').getByRole('button', { name: 'Light', exact: true }).click();
  await page.reload();
  await expect(page.locator('#loader')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('a saved Light theme reaches the loader before the app script runs', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('terrapin.theme', 'light');
  });
  // Keep the loader on screen: abort the app entry, the inline loader script still runs.
  await page.route('**/assets/*.js', (route) => route.abort());
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('#loader')).toBeVisible();
  const colours = await page.evaluate(() => {
    const style = getComputedStyle(document.querySelector('#loader')!);
    return { background: style.backgroundColor, text: style.color };
  });
  expect(colours.background).toBe('rgb(220, 236, 243)');
  expect(colours.text).toBe('rgb(36, 23, 8)');
});

test('both themes are axe clean on the start, playing and end screens', async ({ page }) => {
  test.setTimeout(180_000);
  for (const theme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await resetSettings(page);
    await noAxeViolations(page);

    await page.getByRole('button', { name: 'Start' }).click();
    await expect(page.locator('#hud')).toBeVisible();
    await expect(page.locator('#current-pin')).toBeVisible();
    await noAxeViolations(page);

    for (const code of order) await commitOne(page, code);
    await expect(page.locator('#end-screen')).toBeVisible();
    await noAxeViolations(page);
  }
});

test('Low-poly switches without a reload, adds no draw calls, and keeps the same hit test and borders', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await resetSettings(page);

  const runWith = async (style: 'atlas' | 'lowpoly') => {
    await page.evaluate((s) => localStorage.setItem('terrapin.globeStyle', s), style);
    await page.goto(`/?seed=${SEED}&level=easy`);
    await expect(page.locator('#loader')).toHaveCount(0);
    expect(await page.evaluate(() => window.__terrapin.state().style)).toBe(style);
    await page.getByRole('button', { name: 'Start' }).click();
    await page.waitForTimeout(300);
    return page.evaluate(() => window.__terrapin.stats());
  };

  const atlas = await runWith('atlas');
  const lowpoly = await runWith('lowpoly');
  console.log(`atlas: ${atlas.calls} calls, ${atlas.triangles} triangles`);
  console.log(`lowpoly: ${lowpoly.calls} calls, ${lowpoly.triangles} triangles`);
  expect(lowpoly.calls).toBe(atlas.calls);
  expect(lowpoly.triangles).toBeLessThan(600_000);
  expect(lowpoly.triangles).not.toBe(atlas.triangles);

  // Same data, same judged point: the first flag still commits exactly once.
  const state = await page.evaluate(() => window.__terrapin.state());
  expect(state.borders).toBe(true);
  await commitOne(page, order[0]);
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().index)).toBe(1);

  // The LoW-poly choice survives a reload, and switching back is a UI action, not a reload.
  await page.reload();
  await expect(page.locator('#loader')).toHaveCount(0);
  expect(await page.evaluate(() => window.__terrapin.state().style)).toBe('lowpoly');
  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.locator('#settings-screen');
  await expect(settings.getByRole('button', { name: 'Low-poly', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await settings.getByRole('button', { name: 'Atlas', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().style)).toBe('atlas');
  expect(await page.evaluate(() => localStorage.getItem('terrapin.globeStyle'))).toBe('atlas');
});
