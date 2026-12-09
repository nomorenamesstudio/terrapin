// Screenshots for the Zen look review. Run against the Vite dev server:
//   npx vite --port 5199 --strictPort
//   node scripts/zen-shots.mjs
// Real GPU is not available here; Chromium falls back to its software WebGL
// (SwiftShader), which is what the report must name.
import { mkdir, readdir, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = process.env.ZEN_URL ?? 'http://127.0.0.1:5199/zen.html';
const OUT = '.artifacts/zen2';
const zenMinZoom = Number(
  readFileSync('src/zen/config.ts', 'utf8').match(/ZEN_MIN_ZOOM = ([\d.]+)/)?.[1] ?? 0.1,
);

const views = {
  europe: { lon: 10, lat: 50, zoom: 2.6 },
  alps: { lon: 10.5, lat: 44.5, zoom: 0.45 },
  himalaya: { lon: 84, lat: 27.5, zoom: 0.4 },
  southAmerica: { lon: -60, lat: -20, zoom: 1.35 },
  andesClose: { lon: -70, lat: -30, zoom: 0.35 },
  japan: { lon: 138, lat: 36, zoom: 0.35 },
  antimeridian: { lon: 179, lat: 56, zoom: 0.9 },
  safeClose: { lon: 86.9, lat: 28, zoom: zenMinZoom }, // Everest: worst case for clearance
  closest: { lon: 10, lat: 23, zoom: zenMinZoom }, // flat Sahara: shows the cork grain
  closestAlps: { lon: 10.5, lat: 46.5, zoom: zenMinZoom },
  vatican: { lon: 12.453, lat: 41.904, zoom: zenMinZoom },
  monaco: { lon: 7.42, lat: 43.73, zoom: zenMinZoom },
};

const painted = [
  ['IT', [12.5, 42.5]],
  ['FR', [2.5, 47]],
  ['ES', [-4, 40]],
  ['DE', [10, 51]],
  ['CH', [8, 46.8]],
  ['AT', [14, 47.5]],
  ['SI', [14.8, 46]],
  ['HR', [16, 45]],
  ['HU', [19, 47]],
  ['CZ', [15, 50]],
  ['SK', [19, 48.7]],
  ['PL', [19, 52]],
  ['BE', [4.5, 50.5]],
  ['NL', [5.5, 52.2]],
  ['PT', [-8, 39.5]],
  ['IE', [-8, 53]],
  ['GB', [-2, 54]],
  ['DK', [9.5, 56]],
];

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl'],
});
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
});
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});
await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, {
  timeout: 180_000,
});
await page.waitForTimeout(500);
await mkdir(OUT, { recursive: true });

const settle = async (ms = 250) => {
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  if (ms > 0) await page.waitForTimeout(ms);
};

const setView = async (v) => {
  await page.evaluate((next) => window.zen.setView(next), v);
  await settle(400);
};

const shot = async (name) => page.screenshot({ path: `${OUT}/${name}.png`, timeout: 120_000 });

const download = (await Promise.all(
  (await readdir('public/zen')).map(async (name) => ({
    name,
    bytes: (await stat(`public/zen/${name}`)).size,
  })),
)).reduce((sum, f) => sum + f.bytes, 0);
console.log(`zen download: ${(download / 1e6).toFixed(2)} MB`);

const stats = await page.evaluate(() => ({
  ...window.zen.stats(),
  view: window.zen.getView(),
  cameraDistance: window.zen.cameraDistance(),
  everest: window.zen.elevationAt(86.925, 27.988),
  mariana: window.zen.elevationAt(142.2, 11.35),
  alpsSurface: window.zen.surfaceHeight(7.0, 46.0),
}));
console.log('stats', JSON.stringify(stats, null, 2));

await setView(views.europe);
await shot('01-europe-bare');

await setView(views.alps);
await shot('02-alps-italy');

await setView(views.himalaya);
await shot('03-himalaya');

await setView(views.southAmerica);
await shot('04-south-america');

await setView(views.alps);
await page.evaluate(() => window.zen.paint('IT', [12.5, 42.5]));
await page.waitForTimeout(350);
await shot('05-mid-paint-italy');
await page.evaluate(() => window.zen.finishPaint());
await settle(400);
await shot('05b-italy-painted');

await page.evaluate((list) => {
  for (const [code, pin] of list) window.zen.paint(code, pin);
  window.zen.finishPaint();
}, painted);
await setView({ lon: 8, lat: 47, zoom: 1.1 });
await shot('06-fully-painted-europe');
console.log('painted stats', JSON.stringify(await page.evaluate(() => window.zen.stats())));

await setView(views.safeClose);
const everestClose = await page.evaluate(() => {
  const v = window.zen.getView();
  return {
    view: v,
    cameraDistance: window.zen.cameraDistance(),
    aimSurface: window.zen.surfaceHeight(v.lon, v.lat),
    clearance: window.zen.cameraDistance() - window.zen.surfaceHeight(v.lon, v.lat),
  };
});
console.log('everest closest', JSON.stringify(everestClose));

await setView(views.closest);
await page.waitForTimeout(250);
const close = await page.evaluate(() => {
  const v = window.zen.getView();
  return {
    view: v,
    cameraDistance: window.zen.cameraDistance(),
    aimSurface: window.zen.surfaceHeight(v.lon, v.lat),
    clearance: window.zen.cameraDistance() - window.zen.surfaceHeight(v.lon, v.lat),
  };
});
console.log('closest zoom', JSON.stringify(close));
await shot('07-closest-zoom');

await setView(views.closestAlps);
await shot('07b-closest-alps');

await setView(views.japan);
await page.evaluate(() => window.zen.paint('JP', [138, 36]));
await page.evaluate(() => window.zen.finishPaint());
await settle(400);
await shot('08-diag-japan');

await setView(views.antimeridian);
await shot('09-diag-antimeridian');

await page.evaluate(() => {
  window.zen.paint('RU', [90, 60]);
  window.zen.paint('FJ', [178, -17.8]);
  window.zen.finishPaint();
});
await settle(600);
await setView(views.antimeridian);
await shot('10-diag-antimeridian-paint');

// Coverage checks at the two other relief extremes: paint the Andes and the
// Himalaya and inspect them close in.
await setView(views.southAmerica);
await page.evaluate(() => {
  window.zen.paint('CL', [-70, -30]);
  window.zen.paint('AR', [-64, -35]);
  window.zen.finishPaint();
});
await settle(400);
await shot('11-andes-painted');

await setView(views.andesClose);
await shot('11b-andes-close');

await setView(views.himalaya);
await page.evaluate(() => {
  window.zen.paint('NP', [84, 28]);
  window.zen.paint('BT', [90.4, 27.5]);
  window.zen.finishPaint();
});
await settle(400);
await shot('12-himalaya-painted');

await setView(views.vatican);
await page.evaluate(() => {
  window.zen.paint('VA', [12.453, 41.904]);
  window.zen.finishPaint();
});
await settle(400);
await shot('13-vatican');

await setView(views.monaco);
await page.evaluate(() => {
  window.zen.paint('MC', [7.42, 43.73]);
  window.zen.finishPaint();
});
await settle(400);
await shot('14-monaco');

if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log('no page errors');
}
await browser.close();
