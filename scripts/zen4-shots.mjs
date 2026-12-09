// Zen look screenshots at 390x844, DPR 3. Run against a test preview:
//   npm run build:test
//   npx vite preview --outDir dist-test --port 4180 --strictPort
//   node scripts/zen4-shots.mjs
import { statSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const BASE = process.env.ZEN_URL ?? 'http://localhost:4180/';
const OUT = process.env.ZEN_OUT ?? '.artifacts/zen6';
const KEY = 'terrapin.zen.progress.europe.easy.none';

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl'],
});
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
});
const errors = [];
page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(`console: ${message.text()}`);
});
await mkdir(OUT, { recursive: true });

const settle = async (ms = 500) => {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  if (ms > 0) await page.waitForTimeout(ms);
};
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png`, timeout: 120_000 });

async function boot(data = null) {
  await page.goto(BASE);
  await page.evaluate(
    ({ key, data }) => {
      localStorage.clear();
      localStorage.setItem('terrapin.mode', 'zen');
      if (data) localStorage.setItem(key, JSON.stringify(data));
    },
    { key: KEY, data },
  );
  await page.reload();
  await page.waitForFunction(() => !document.querySelector('#loader'), null, { timeout: 180_000 });
  await page.getByRole('button', { name: 'Start' }).click();
  await page.waitForSelector('#zen-root', { state: 'visible', timeout: 120_000 });
  await page.waitForFunction(() => !!window.__zen, null, { timeout: 120_000 });
  await settle(700);
}

const setView = async (view) => {
  await page.evaluate((next) => window.__zen.setView(next), view);
  await settle(600);
};

const stats = async () => page.evaluate(() => window.__zen.stats());
const hidePins = async () =>
  page.addStyleTag({ content: '#zen-pins,#zen-dot{display:none!important}' });

// World, Europe and the Mediterranean with Malta and Monaco.
await boot();
await setView({ lon: 10, lat: 20, zoom: 1.5 });
await shot('01-world');
const worldStats = await stats();

await setView({ lon: 15, lat: 52, zoom: 0.8 });
await shot('02-europe');

await setView({ lon: 11, lat: 40, zoom: 0.5 });
await shot('03-mediterranean');

// Tiny islands read as cork land before they are painted: Malta, Monaco and the
// two far-flung microstates the height map misses.
await hidePins();
await setView({ lon: 14.44, lat: 35.9, zoom: 0.12 });
await shot('04-malta');
await setView({ lon: 7.42, lat: 43.73, zoom: 0.12 });
await shot('05-monaco');
// Paint it so the enlarged shape is unmistakable over the host terrain.
await page.evaluate(() => {
  window.__zen.paint('MC', [7.42, 43.73]);
  window.__zen.holdPaint(1800);
});
await settle(200);
await shot('05b-monaco-painted');
await setView({ lon: 73.51, lat: 4.18, zoom: 0.12 });
await shot('06-maldives');
await setView({ lon: 103.82, lat: 1.35, zoom: 0.12 });
await shot('07-singapore');

// Several frames of one live reveal: the paint must flow from the pin for 1.8 s.
// Screenshots are slow under software WebGL, so each frame is pinned at its age.
await boot();
await setView({ lon: 12.5, lat: 42.5, zoom: 0.32 });
const revealFrames = [120, 420, 900, 1750];
for (const [index, age] of revealFrames.entries()) {
  await page.evaluate((ms) => {
    window.__zen.paint('IT', [12.5, 42.5]);
    window.__zen.holdPaint(ms);
  }, age);
  await settle(150);
  await shot(`${String(8 + index).padStart(2, '0')}-reveal-${String(age).padStart(4, '0')}`);
}

// The limb with the far side full of borders: nothing may leak onto the near side.
await boot();
await hidePins();
await setView({ lon: -122, lat: 46.5, zoom: 2.2 });
await shot('12-limb-far-side');

const files = ['height.webp', 'normal.webp', 'paint.webp', 'cork-albedo.webp', 'cork-normal.webp'];
const bytes = files.reduce((sum, file) => sum + statSync(`public/zen/${file}`).size, 0);

console.log(`world stats: ${JSON.stringify(worldStats)}`);
console.log(`zen download: ${(bytes / 1e6).toFixed(2)} MB (${bytes} bytes)`);
if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log('no page errors');
}
await browser.close();
