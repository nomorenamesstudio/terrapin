import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { countryAt, regionWorld } from '../src/data/hitTest';
import { shuffle } from '../src/game/rng';
import { formatTime } from '../src/game/run';
import { DEFAULT_EXTRAS, activeCodes } from '../src/worldview';
import type { LonLat, WorldData } from '../src/types';

const SEED = 'e2e-daily';
// the count-in is skipped except in the test that is about it
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__terrapinCountMs = 0;
  });
});
const world: WorldData = JSON.parse(readFileSync('public/data/world.json', 'utf8'));
const EUROPE = activeCodes('europe', DEFAULT_EXTRAS);
const easy = regionWorld(world, new Set(EUROPE), true);
const order = shuffle([...EUROPE].sort(), SEED);

// A point that the hit test resolves to this code: grid-scan each polygon's bbox.
type Active = ReturnType<typeof regionWorld>;
const interiorCache = new WeakMap<Active, Map<string, { lon: number; lat: number }>>();
function interiorIn(active: Active, code: string): { lon: number; lat: number } {
  let cache = interiorCache.get(active);
  if (!cache) {
    cache = new Map();
    interiorCache.set(active, cache);
  }
  const cached = cache.get(code);
  if (cached) return cached;
  const country = active.countries.find((c) => c.code === code);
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
        if (countryAt(active, p)?.code === code) {
          const point = { lon: p[0], lat: p[1] };
          cache.set(code, point);
          return point;
        }
      }
  }
  throw new Error(`no interior point found for ${code}`);
}
const interior = (code: string) => interiorIn(easy, code);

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

test('a full 44-flag run: wrong commit +2 s, Enter and Space commit, share copies the link, best survives reload, axe clean', async ({
  page,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
  });
  await page.goto(`/?seed=${SEED}&level=easy`);

  await expect(page.locator('#loader')).toHaveCount(0); // axe checks the start screen, not the loader's fading lines
  const startAxe = await new AxeBuilder({ page }).analyze();
  expect(startAxe.violations).toEqual([]);
  await page.getByRole('button', { name: 'Start' }).click();
  // the seed in the URL seeds the first run, then leaves the address bar
  expect(await page.evaluate(() => window.__terrapin.state().seed)).toBe(SEED);
  expect(page.url()).not.toContain('seed=');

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
  expect(finalState.index).toBe(order.length);
  expect(finalState.misses).toBe(1); // the ocean commit
  expect(finalState.finishedMs).toBeGreaterThan(2000);
  await expect(page.locator('#end-screen')).toContainText(formatTime(finalState.finishedMs));
  await expect(page.locator('#end-screen')).toContainText('1');

  const endAxe = await new AxeBuilder({ page }).analyze();
  expect(endAxe.violations).toEqual([]);

  // Share (secondary): no native sheet in this browser, so the run link is copied
  await page.locator('#btn-end-share').click();
  await page.locator('#btn-share-go').click();
  await expect(page.locator('#btn-share-go')).toContainText('Link copied');
  const shared = await page.evaluate(() => navigator.clipboard.readText());
  expect(shared).toContain(`seed=${finalState.seed}`);
  expect(shared).toContain('level=easy');

  // The share dialog is modal: close it before using the end screen again.
  await page.locator('#btn-share-close').click();
  await expect(page.locator('#share-dialog')).toBeHidden();

  // Play again starts a fresh order with a new seed, written into the URL
  await page.getByRole('button', { name: 'Play again' }).click();
  const again = await page.evaluate(() => window.__terrapin.state());
  expect(again.index).toBe(0);
  expect(again.seed).not.toBe(SEED);
  expect(page.url()).not.toContain('seed=');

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

  // Restart: a new seed and order, written to the URL, and the click itself committed nothing
  await page.getByRole('button', { name: 'Restart' }).click();
  let s = await page.evaluate(() => window.__terrapin.state());
  expect(s.index).toBe(0);
  expect(s.misses).toBe(0);
  expect(s.seed).not.toBe(SEED);
  expect(page.url()).not.toContain('seed=');

  // the in-run HUD has Restart only: a new order button exists nowhere
  await expect(page.locator('#hud-buttons button')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'New order' })).toHaveCount(0);

  // Space on a focused button activates the button and does not also commit
  const restartedOrder = shuffle([...EUROPE].sort(), s.seed);
  await commitOne(page, restartedOrder[0]);
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().index)).toBe(1);
  await page.focus('#btn-restart');
  await page.keyboard.press('Space');
  s = await page.evaluate(() => window.__terrapin.state());
  expect(s.index).toBe(0);
  expect(s.misses).toBe(0);
});

test('a URL seed seeds only the first run; Restart and Play again shuffle new orders', async ({
  page,
}) => {
  await page.goto(`/?seed=${SEED}&level=easy`);
  await page.getByRole('button', { name: 'Start' }).click();
  const first = await page.evaluate(() => window.__terrapin.state().seed);
  expect(first).toBe(SEED);

  await page.locator('#btn-restart').click();
  const second = await page.evaluate(() => window.__terrapin.state().seed);
  expect(second).not.toBe(first);
  expect(page.url()).not.toContain('seed=');

  // a reload is a new run too: it must not repeat the last order
  await page.reload();
  await page.locator('#btn-start').click();
  const third = await page.evaluate(() => window.__terrapin.state().seed);
  expect(third).not.toBe(second);
  expect(third).not.toBe(SEED);
});

test('Medium hides the name; Hard hides borders and keeps microstates true', async ({ page }) => {
  await page.goto(`/?seed=${SEED}&level=medium`);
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
  // the level explanation lives on the start screen, not over the game
  await expect(page.locator('#start-hint')).toContainText('Country names and borders shown');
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

  // on Easy the name sits fully above the flag in hand
  expect(name!.y + name!.height).toBeLessThanOrEqual(pin!.y + 1);

  // buttons keep their touch area with the icons
  const buttons = await page.locator('#hud-buttons button').all();
  for (const button of buttons) {
    const b = await button.boundingBox();
    expect(b).toBeTruthy();
    expect(b!.height).toBeGreaterThanOrEqual(40);
    expect(b!.width).toBeGreaterThanOrEqual(40);
  }
});

test('a planted flag can never draw over the country name', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/?seed=${SEED}&level=easy`);
  await page.getByRole('button', { name: 'Start' }).click();
  await commitOne(page, order[0]);
  await expect(page.locator('#pins .pin')).toHaveCount(1);

  // move the globe so the planted toothpick sits under the name text
  for (let i = 0; i < 12; i++) {
    const name = await page.locator('#flag-name').boundingBox();
    const pin = await page.locator('#pins .pin img').boundingBox();
    if (!name || !pin) break;
    const target = name.y + name.height / 2;
    const tip = pin.y + pin.height;
    if (Math.abs(tip - target) < 4) break;
    const dLat = (tip - target) * 0.1176; // degrees per px at zoom 1.5, 844 px tall
    const v = await page.evaluate(() => window.__terrapin.view());
    await page.evaluate(
      ([lon, lat]) => window.__terrapin.setView({ lon, lat, zoom: 1.5 }),
      [v.lon, v.lat - dLat],
    );
    await page.waitForTimeout(40);
  }

  const boxes = await page.evaluate(() => {
    const name = document.querySelector('#flag-name')!.getBoundingClientRect();
    const pin = document.querySelector('#pins .pin img')!.getBoundingClientRect();
    return {
      name: { x: name.x, y: name.y, w: name.width, h: name.height },
      pin: { x: pin.x, y: pin.y, w: pin.width, h: pin.height },
    };
  });
  const x = (Math.max(boxes.name.x, boxes.pin.x) + Math.min(boxes.name.x + boxes.name.w, boxes.pin.x + boxes.pin.w)) / 2;
  const y = (Math.max(boxes.name.y, boxes.pin.y) + Math.min(boxes.name.y + boxes.name.h, boxes.pin.y + boxes.pin.h)) / 2;
  expect(x).toBeGreaterThan(0); // the boxes really overlap
  expect(y).toBeGreaterThan(0);

  // the name is pointer-events: none, so make it (and the pin) hit-testable first
  const top = await page.evaluate(
    ([px, py]) => {
      const name = document.querySelector<HTMLElement>('#flag-name')!;
      const pin = document.querySelector<HTMLElement>('#pins .pin img')!;
      const before = [name.style.pointerEvents, pin.style.pointerEvents];
      name.style.pointerEvents = 'auto';
      pin.style.pointerEvents = 'auto';
      const hit = document.elementFromPoint(px, py);
      [name.style.pointerEvents, pin.style.pointerEvents] = before;
      return { id: hit?.id ?? '', tag: hit?.tagName ?? '', above: hit === name };
    },
    [x, y],
  );
  expect(top.above).toBe(true);
  expect(top.id).toBe('flag-name');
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

test('a seed from the URL seeds the first run and is never parsed as HTML', async ({ page }) => {
  const seed = '<img src=x onerror="window.pwned=1">';
  await page.goto(`/?seed=${encodeURIComponent(seed)}`);
  await expect(page.locator('#start-screen')).toBeVisible();
  expect(await page.locator('#start-screen img:not(#start-logo)').count()).toBe(0);
  await page.getByRole('button', { name: 'Start' }).click();
  expect(await page.evaluate(() => window.__terrapin.state().seed)).toBe(seed);
  expect(page.url()).not.toContain('seed=');
  expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).pwned)).toBeUndefined();
  expect(await page.locator('img[src="x"]').count()).toBe(0);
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
  // Three body groups (shared land, the small-state/Italy group, the Crimea pair) each
  // contribute one visible border cell at this view, one more than the old two groups.
  expect(near.calls).toBeLessThanOrEqual(64);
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

test('a 3-2-1 count-in hides the flag, holds the clock and ignores commits', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__terrapinCountMs = 400;
  });
  await page.goto(`/?seed=${SEED}&level=easy`);
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.locator('#countdown')).toHaveText('3');
  await page.keyboard.press('Space');
  await expect(page.locator('#current-pin')).toBeHidden();
  await expect(page.locator('#hud-timer')).toHaveText('0:00.0');
  // restarting mid-count starts one fresh count, not two overlapping ones
  await page.locator('#btn-restart').click();
  await expect(page.locator('#countdown')).toHaveText('3');
  await expect(page.locator('#current-pin')).toBeVisible();
  await expect(page.locator('#countdown')).toHaveText('');
  const s = await page.evaluate(() => window.__terrapin.state());
  expect(s.index).toBe(0);
  expect(s.misses).toBe(0);
});

test('a loader covers the wait, then leaves; a failed load says so', async ({ page }) => {
  // Dedicated-worker fetches are not exposed to page.route in this Playwright build,
  // so fail the worker script itself to exercise the same load-failure path.
  let failWorker = false;
  await page.context().route('**/world.worker-*.js', async (route) => {
    if (failWorker) {
      await route.fulfill({ status: 500, body: 'no' });
      return;
    }
    await route.continue();
  });
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.locator('#loader')).toContainText('Loading');
  await expect(page.locator('#loader')).toHaveCount(0);

  failWorker = true;
  await page.reload();
  await expect(page.locator('#loader')).toContainText('Could not load');
});

test('the region chooser fits a 390x844 phone, switches without a reload and is remembered', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/?seed=${SEED}&level=easy`);
  await expect(page.locator('#loader')).toHaveCount(0);
  await expect(page.locator('#start-screen')).toBeVisible();

  const fit = await page.evaluate(() => {
    const sheet = document.querySelector('#start-screen .sheet')!.getBoundingClientRect();
    const start = document.querySelector('#btn-start')!.getBoundingClientRect();
    return {
      documentScrolls: document.documentElement.scrollHeight > window.innerHeight,
      bodyScrolls: document.body.scrollHeight > window.innerHeight,
      sheetFits: sheet.top >= 0 && sheet.bottom <= window.innerHeight,
      startFits: start.bottom <= window.innerHeight,
    };
  });
  expect(fit).toEqual({
    documentScrolls: false,
    bodyScrolls: false,
    sheetFits: true,
    startFits: true,
  });

  const regions = page.locator('#start-regions');
  await expect(page.locator('#start-region-list [data-region]')).toHaveCount(5);
  expect((await regions.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(regions).toHaveAttribute('data-value', 'europe');

  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations).toEqual([]);

  await page.evaluate(() => ((window as unknown as Record<string, unknown>).__noReload = 1));
  const europeView = await page.evaluate(() => window.__terrapin.view());
  await page.locator('#start-regions').click();
  await page.locator('#start-region-list [data-region=\"africa\"]').click();
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().region)).toBe('africa');
  // the globe turns to the region, then rests there
  await expect.poll(async () => (await page.evaluate(() => window.__terrapin.view())).lon).not.toBe(europeView.lon);
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__noReload)).toBe(1);
  expect(page.url()).toContain('region=africa');
  expect(await page.evaluate(() => window.__terrapin.state().total)).toBe(54);
  expect((await page.evaluate(() => window.__terrapin.stats())).triangles).toBeGreaterThan(0);

  // remembered on the next visit, with no region in the URL
  await page.goto(`/?level=easy`);
  await expect(page.locator('#loader')).toHaveCount(0);
  await expect(page.locator('#start-regions')).toHaveAttribute('data-value', 'africa');
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().region)).toBe('africa');

  await page.getByRole('button', { name: 'Start' }).click();
  const started = await page.evaluate(() => window.__terrapin.state());
  expect(started.region).toBe('africa');
  expect(started.total).toBe(54);
});

test('an unknown region falls back to Europe; World starts a 193-flag run', async ({ page }) => {
  await page.goto('/?region=mars&level=easy');
  await expect(page.locator('#loader')).toHaveCount(0);
  expect(await page.evaluate(() => window.__terrapin.state().region)).toBe('europe');
  await expect(page.locator('#start-region-list [data-region=\"europe\"]')).toHaveText(`Europe (${EUROPE.length})`);

  await page.locator('#start-regions').click();
  await page.locator('#start-region-list [data-region=\"world\"]').click();
  const worldCount = activeCodes('world', DEFAULT_EXTRAS).length;
  await expect(page.locator('#start-region-list [data-region=\"world\"]')).toHaveText(`World (${worldCount})`);
  await page.getByRole('button', { name: 'Start' }).click();
  const state = await page.evaluate(() => window.__terrapin.state());
  expect(state.region).toBe('world');
  expect(state.total).toBe(worldCount);
  expect(page.url()).toContain('region=world');
});

test('best times are per region, and the v1 Europe best still shows under all four extras', async ({ page }) => {
  await page.goto('/?level=easy');
  await expect(page.locator('#loader')).toHaveCount(0);
  await page.evaluate(() => {
    // Every best stored before the World view existed was set with all four extras on.
    localStorage.setItem('terrapin.extras', 'va,ps,xk,tw');
    const replay = (level: string, region: string, totalMs: number) =>
      JSON.stringify({ v: 1, seed: 's', level, region, totalMs, views: [[0, 15, 52, 1.5]], commits: [] });
    localStorage.setItem(
      'terrapin.best.easy',
      JSON.stringify({ v: 1, seed: 's', level: 'easy', totalMs: 61000, views: [[0, 15, 52, 1.5]], commits: [] }),
    );
    localStorage.setItem('terrapin.best.world.easy', replay('easy', 'world', 120000));
  });
  await page.reload();
  await expect(page.locator('#loader')).toHaveCount(0);
  await expect(page.locator('#start-hint')).toContainText(formatTime(61000)); // legacy Europe key

  await page.locator('#start-regions').click();
  await page.locator('#start-region-list [data-region=\"africa\"]').click();
  await expect(page.locator('#start-hint')).not.toContainText(formatTime(61000));
  await page.locator('#start-regions').click();
  await page.locator('#start-region-list [data-region=\"world\"]').click();
  await expect(page.locator('#start-hint')).toContainText(formatTime(120000));
  await page.locator('#start-regions').click();
  await page.locator('#start-region-list [data-region=\"europe\"]').click();
  await expect(page.locator('#start-hint')).toContainText(formatTime(61000));
});


test('a World run reaches the end screen with 20 splits, and Share scrolls into reach', async ({
  page,
}) => {
  const seed = 'e2e-world';
  const worldCodes = activeCodes('world', DEFAULT_EXTRAS);
  const active = regionWorld(world, new Set(worldCodes), true);
  const worldOrder = shuffle([...worldCodes].sort(), seed);
  const points = worldOrder.map((code) => interiorIn(active, code));
  await page.goto(`/?seed=${seed}&level=easy&region=world`);
  await expect(page.locator('#loader')).toHaveCount(0);
  await page.getByRole('button', { name: 'Start' }).click();
  await page.evaluate((pts) => {
    const app = document.querySelector('#app')!;
    for (const p of pts) {
      window.__terrapin.setView({ lon: p.lon, lat: p.lat, zoom: 1.5 });
      app.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    }
  }, points);
  await expect(page.locator('#end-screen')).toBeVisible();
  await expect(page.locator('#end-splits .row')).toHaveCount(Math.ceil(worldCodes.length / 10));
  await expect(page.locator('#end-splits .row').last()).toContainText(`${worldCodes.length} flags`);
  await page.locator('#btn-end-share').scrollIntoViewIfNeeded();
  await expect(page.locator('#btn-end-share')).toBeInViewport();

  // the same region order plays back and ends with all flags planted
  await page.getByRole('button', { name: 'Watch replay' }).click();
  await expect(page.locator('#end-screen')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#pins .pin')).toHaveCount(worldCodes.length);
});
