// Stage 3 Zen screenshots at 390x844. Run against a test preview build:
//   npm run build:test
//   npx vite preview --outDir dist-test --port 4180 --strictPort
//   node scripts/zen3-shots.mjs
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { geoArea, geoContains } from 'd3-geo';

const BASE = process.env.ZEN_URL ?? 'http://localhost:4180/';
const OUT = '.artifacts/zen3';
const KEY = 'terrapin.zen.progress.europe.easy.none';
const EUROPE = 'ad al at by be ba bg hr cy cz dk ee fi fr de gr hu is ie it lv li lt lu mt md mc me nl mk no pl pt ro ru sm rs sk si es se ch ua gb'
  .split(' ')
  .map((code) => code.toUpperCase());
const REGION_START = { lon: 15, lat: 52, zoom: 1.5 };
const world = JSON.parse(readFileSync('public/data/world.json', 'utf8'));
const variants = new Map(world.enlargedMicrostates.map((country) => [country.code, country]));
const shapeOf = (country) => ({
  type: 'MultiPolygon',
  coordinates: country.polygons,
});
const meta = new Map(
  world.countries.map((country) => {
    const active = variants.get(country.code) ?? country;
    let minX = 180;
    let minY = 90;
    let maxX = -180;
    let maxY = -90;
    for (const poly of active.polygons)
      for (const ring of poly)
        for (const [x, y] of ring) {
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
    return [country.code, { country: active, bbox: [minX, minY, maxX, maxY], area: geoArea(shapeOf(active)) }];
  }),
);

function countryAt(point) {
  let best = null;
  let bestArea = Infinity;
  for (const { country, bbox, area } of meta.values()) {
    if (point[0] < bbox[0] || point[0] > bbox[2] || point[1] < bbox[1] || point[1] > bbox[3]) continue;
    if (area >= bestArea) continue;
    if (!geoContains(shapeOf(country), point)) continue;
    best = country;
    bestArea = area;
  }
  return best;
}

const interiors = new Map();
function interior(code) {
  if (interiors.has(code)) return interiors.get(code);
  const country = variants.get(code) ?? meta.get(code)?.country;
  if (!country) throw new Error(`no ${code}`);
  for (const poly of country.polygons) {
    const ring = poly[0];
    let minX = 180;
    let minY = 90;
    let maxX = -180;
    let maxY = -90;
    for (const [x, y] of ring) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    for (let i = 0; i <= 24; i++)
      for (let j = 0; j <= 24; j++) {
        const p = [minX + ((maxX - minX) * i) / 24, minY + ((maxY - minY) * j) / 24];
        if (countryAt(p)?.code === code) {
          const point = { lon: p[0], lat: p[1] };
          interiors.set(code, point);
          return point;
        }
      }
  }
  throw new Error(`no interior for ${code}`);
}

const progress = (order, codes) => ({
  v: 1,
  region: 'europe',
  level: 'easy',
  extras: [],
  order,
  placed: codes.map((code) => ({ code, pin: [interior(code).lon, interior(code).lat] })),
});

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl'],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(`console: ${message.text()}`);
});
await mkdir(OUT, { recursive: true });

const settle = async (ms = 350) => {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  if (ms > 0) await page.waitForTimeout(ms);
};
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png`, timeout: 120_000 });

async function boot(data, mode = 'zen') {
  await page.goto(BASE);
  await page.evaluate(
    ({ key, data, mode }) => {
      localStorage.clear();
      if (mode) localStorage.setItem('terrapin.mode', mode);
      if (data) localStorage.setItem(key, JSON.stringify(data));
    },
    { key: KEY, data, mode },
  );
  await page.reload();
  await page.waitForFunction(() => !document.querySelector('#loader'), null, { timeout: 180_000 });
}

async function openZen() {
  await page.getByRole('button', { name: 'Start' }).click();
  await page.waitForSelector('#zen-root', { state: 'visible', timeout: 120_000 });
  await page.waitForFunction(() => !!window.__zen, null, { timeout: 120_000 });
  await settle(600);
}

const setView = async (view) => {
  await page.evaluate((next) => window.__zen.setView(next), view);
  await settle(700);
};

// 1. Start screen with the Speedrun / Zen switch, on the default Speedrun.
await boot(null, null);
await settle(400);
await shot('01-start-screen');

// 2. Zen Europe, fresh.
await boot(null);
await openZen();
await setView(REGION_START);
await shot('02-zen-europe-fresh');

// 3. Alpine progress: several planted flags and their paint, with Austria next.
const alpine = ['CH', 'IT', 'DE', 'FR', 'SI', 'HR', 'HU', 'LI'];
const order = [...alpine, 'AT', ...EUROPE.filter((code) => !alpine.includes(code) && code !== 'AT')];
await page.locator('#zen-back').click();
await page.waitForSelector('#start-screen', { state: 'visible' });
await boot(progress(order, alpine));
await openZen();
await setView({ lon: 10.5, lat: 47.5, zoom: 0.2 });
await shot('03-flags-over-the-alps');

// 4. A wrong placement: the flag lifts, the place is named softly.
await page.locator('#zen-back').click();
await page.waitForSelector('#start-screen', { state: 'visible' });
await boot(progress(['FR', ...EUROPE.filter((code) => code !== 'FR')], []));
await openZen();
const wrong = interior('DE');
await setView({ lon: wrong.lon, lat: wrong.lat, zoom: 0.9 });
await page.keyboard.press('Space');
await page.waitForTimeout(280);
await shot('04-wrong-placement');

// 5. Resume the Alpine run from storage after a reload.
await page.locator('#zen-back').click();
await page.waitForSelector('#start-screen', { state: 'visible' });
await boot(progress(order, alpine));
await openZen();
await setView({ lon: 10.5, lat: 47.5, zoom: 0.2 });
await shot('05-resumed-run');

// 6. Finished state over the painted globe.
const finishOrder = EUROPE;
const already = finishOrder.slice(0, -1);
await page.locator('#zen-back').click();
await page.waitForSelector('#start-screen', { state: 'visible' });
await boot(progress(finishOrder, already));
await openZen();
const last = interior(finishOrder[finishOrder.length - 1]);
await setView({ lon: last.lon, lat: last.lat, zoom: 0.9 });
await page.keyboard.press('Space');
await page.waitForSelector('#zen-end', { state: 'visible', timeout: 60_000 });
await page.waitForTimeout(2300);
await setView({ lon: 10, lat: 48, zoom: 0.8 });
await page.waitForTimeout(300);
await shot('06-finished');

console.log(`alpine pins expected: ${alpine.length}`);
console.log(`finished with ${already.length} pre-placed flags`);
if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log('no page errors');
}
await browser.close();
