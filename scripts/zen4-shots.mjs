// Zen surface-polish screenshots at 390x844, DPR 3. Run against a test preview:
//   npm run build:test
//   npx vite preview --outDir dist-test --port 4180 --strictPort
//   node scripts/zen4-shots.mjs
import { readFileSync, statSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const BASE = process.env.ZEN_URL ?? 'http://localhost:4180/';
const OUT = process.env.ZEN_OUT ?? '.artifacts/zen5';
const KEY = 'terrapin.zen.progress.europe.easy.none';
const EUROPE = 'ad al at by be ba bg hr cy cz dk ee fi fr de gr hu is ie it lv li lt lu mt md mc me nl mk no pl pt ro ru sm rs sk si es se ch ua gb'
  .split(' ')
  .map((code) => code.toUpperCase());
const world = JSON.parse(readFileSync('public/data/world.json', 'utf8'));
const variants = new Map(world.enlargedMicrostates.map((country) => [country.code, country]));
const order = ['AT', ...EUROPE.filter((code) => code !== 'AT')];
const painted = {
  v: 1,
  region: 'europe',
  level: 'easy',
  extras: [],
  order,
  placed: [{ code: 'AT', pin: [14.5, 47.5] }],
};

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

// World, Europe, the two big ranges, the Andes, the closest Zen zoom, and a country
// with wet paint over the cork.
await boot();
await setView({ lon: 10, lat: 20, zoom: 1.5 });
await shot('01-world');
const worldStats = await stats();

await setView({ lon: 15, lat: 52, zoom: 0.8 });
await shot('02-europe');

await setView({ lon: 10.5, lat: 46.5, zoom: 0.15 });
await shot('03-alps');

await setView({ lon: 84, lat: 28.5, zoom: 0.15 });
await shot('04-himalaya');

await setView({ lon: -70, lat: -30, zoom: 0.15 });
await shot('05-andes');

await setView({ lon: 10.5, lat: 46.5, zoom: 0.1 });
await shot('06-closest');

await setView({ lon: 0, lat: 89, zoom: 1.5 });
await shot('08-north-pole');

await setView({ lon: -30, lat: 30, zoom: 0.15 });
await shot('09-open-sea');

await boot(painted);
await setView({ lon: 14.5, lat: 47.5, zoom: 0.3 });
await shot('07-painted-country');
const paintedStats = await stats();

const files = ['height.webp', 'normal.webp', 'paint.webp', 'cork-albedo.webp', 'cork-normal.webp'];
const bytes = files.reduce((sum, file) => sum + statSync(`public/zen/${file}`).size, 0);

console.log(`world stats: ${JSON.stringify(worldStats)}`);
console.log(`painted stats: ${JSON.stringify(paintedStats)}`);
console.log(`zen download: ${(bytes / 1e6).toFixed(2)} MB (${bytes} bytes)`);
if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log('no page errors');
}
await browser.close();
