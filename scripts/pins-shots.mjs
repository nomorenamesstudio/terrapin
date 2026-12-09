// Pin art screenshots at 390x844 DPR 3, plus a 197-planted update timing.
//   npm run build:test
//   npx vite preview --outDir dist-test --port 4182 --strictPort
//   node scripts/pins-shots.mjs
import { existsSync, readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const BASE = process.env.PINS_URL ?? 'http://localhost:4182/';
const OUT = '.artifacts/pins';
const world = JSON.parse(readFileSync('public/data/world.json', 'utf8'));

const bbox = (country) => {
  let minX = 180;
  let minY = 90;
  let maxX = -180;
  let maxY = -90;
  for (const poly of country.polygons)
    for (const ring of poly)
      for (const [x, y] of ring) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
  return [(minX + maxX) / 2, (minY + maxY) / 2];
};
// Exactly the 197 playable flags (world.json also carries non-playable territories).
const everywhere = world.countries
  .filter((country) => existsSync(`public/flags/${country.code.toLowerCase()}.svg`))
  .map((country) => ({ code: country.code, at: bbox(country) }));

const balkans = [
  ['SI', [14.8, 46.1]],
  ['HR', [16.4, 45.3]],
  ['BA', [17.8, 44.2]],
  ['RS', [20.8, 44.0]],
  ['ME', [19.3, 42.8]],
  ['XK', [21.0, 42.6]],
  ['AL', [20.0, 41.1]],
  ['MK', [21.7, 41.6]],
  ['BG', [25.0, 42.7]],
  ['GR', [22.0, 39.3]],
  ['RO', [25.0, 45.8]],
  ['HU', [19.0, 47.0]],
  ['SK', [19.5, 48.7]],
  ['CZ', [15.5, 49.8]],
  ['AT', [14.5, 47.5]],
  ['TR', [32.0, 39.0]],
];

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

const settle = async (ms = 450) => {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  if (ms > 0) await page.waitForTimeout(ms);
};
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png`, timeout: 120_000 });

async function bootSpeedrun() {
  await page.addInitScript(() => {
    window.__terrapinCountMs = 0; // skip the 3-2-1 overlay for screenshots
  });
  await page.goto(`${BASE}?seed=pin-art&level=easy&region=europe`);
  await page.evaluate(() => {
    localStorage.setItem('terrapin.globeStyle', 'atlas');
    localStorage.setItem('terrapin.mode', 'speedrun');
  });
  await page.reload();
  await page.waitForSelector('#loader', { state: 'detached', timeout: 180_000 });
  await page.getByRole('button', { name: 'Start' }).click();
  await page.waitForSelector('#pins', { state: 'visible', timeout: 30_000 });
  await page.waitForFunction(() => {
    const layer = document.querySelector('#pins');
    return !!(layer && layer.__pins);
  });
  await settle(700);
}

async function bootZen() {
  // planted flags are the subject of these frames; the in-hand flag gets its own shot
  // (cleared below, restored for the last shot)
  await page.goto(BASE);
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('terrapin.mode', 'zen');
  });
  await page.reload();
  await page.waitForSelector('#loader', { state: 'detached', timeout: 180_000 });
  await page.getByRole('button', { name: 'Start' }).click();
  await page.waitForSelector('#zen-root', { state: 'visible', timeout: 180_000 });
  await page.waitForFunction(() => {
    const layer = document.querySelector('#zen-pins');
    return !!(window.__zen && layer && layer.__pins);
  });
  await settle(900);
}

const setView = async (view) => {
  await page.evaluate((next) => window.__terrapin.setView(next), view);
  await page.evaluate(() => document.querySelector('#pins').__pins.update());
  await settle(500);
};
const zenView = async (view) => {
  await page.evaluate((next) => window.__zen.setView(next), view);
  await settle(700);
};

const setCurrent = async (code, name) => {
  await page.evaluate(([c, n]) => document.querySelector('#pins').__pins.setCurrent(c, n), [code, name]);
  await page.waitForFunction(() => {
    const img = document.querySelector('#current-pin img');
    return !!(img && img.complete && img.naturalWidth > 0);
  });
  await settle(350);
};

const plant = async (pins, at) => {
  await page.evaluate(([list, prefix]) => {
    const layer = document.querySelector(prefix ? '#zen-pins' : '#pins');
    for (const [code, point] of list) layer.__pins.plant(code, point);
    layer.__pins.update();
  }, [pins, at]);
  await settle(500);
};

// 1. The flag in hand: Romania's blue-on-yellow-on-red beside the eye.
await bootSpeedrun();
await setCurrent('RO', 'Romania');
await shot('01-atlas-inhand-romania');

// Square and detailed flags show the hem, weave and colour fidelity.
await setCurrent('CH', 'Switzerland');
await shot('02-atlas-inhand-switzerland');
await setCurrent('US', 'United States');
await shot('03-atlas-inhand-usa');

// 2. Planted flags close up and at survey zoom.
await page.evaluate(() => document.querySelector('#pins').__pins.setCurrent(null));
await plant(balkans, false);
await setView({ lon: 19, lat: 44, zoom: 0.15 });
await shot('04-atlas-planted-close');
await setView({ lon: 15, lat: 47, zoom: 0.5 });
await shot('05-atlas-planted-mid');
await setView({ lon: 12, lat: 35, zoom: 2.0 });
await shot('06-atlas-planted-survey');

// 3. A dense cluster: the crowding splay must still keep flags apart.
await page.evaluate(() => document.querySelector('#pins').__pins.clear());
await plant(
  balkans.filter((_, i) => i < 13),
  false,
);
await setView({ lon: 20.5, lat: 43, zoom: 0.45 });
await shot('07-atlas-balkans-dense');

// 4. A 197-planted render, and what one update costs.
await page.evaluate(() => document.querySelector('#pins').__pins.clear());
await page.evaluate((list) => {
  const pins = document.querySelector('#pins').__pins;
  for (const { code, at } of list) pins.plant(code, at);
  pins.update();
}, everywhere);
await page.waitForTimeout(2500); // bake all sprites before measuring
const timing = await page.evaluate(() => {
  const pins = document.querySelector('#pins').__pins;
  for (let i = 0; i < 8; i++) pins.update(); // warm-up
  const ms = [];
  for (let i = 0; i < 60; i++) {
    const t = performance.now();
    pins.update();
    ms.push(performance.now() - t);
  }
  ms.sort((a, b) => a - b);
  return {
    count: pins.count(),
    median: ms[30],
    p95: ms[56],
    max: ms[59],
    visible: [...document.querySelectorAll('#pins .pin')].filter(
      (el) => el.style.display !== 'none',
    ).length,
  };
});
await page.evaluate(() => window.__terrapin.setView({ lon: 10, lat: 40, zoom: 3.0 }));
await page.evaluate(() => document.querySelector('#pins').__pins.update());
await settle(900);
await shot('08-atlas-197-survey');

// 5. Zen, on the cork globe, close and at survey zoom.
await bootZen();
await page.evaluate(() => document.querySelector('#zen-pins').__pins.setCurrent(null));
await plant(balkans, true);
await zenView({ lon: 19, lat: 44, zoom: 0.15 });
await shot('09-zen-planted-close');
await zenView({ lon: 12, lat: 45, zoom: 2.0 });
await shot('10-zen-planted-survey');
await page.evaluate(() => {
  const layer = document.querySelector('#zen-pins');
  layer.__pins.setCurrent('RO', 'Romania');
});
await page.waitForFunction(() => {
  const img = document.querySelector('#zen-current-pin img');
  return !!(img && img.complete && img.naturalWidth > 0);
});
await settle(600);
await shot('11-zen-inhand-romania');

const wave = await page.evaluate(() => {
  const el = document.querySelector('#zen-current-pin .flag-wave');
  const style = getComputedStyle(el);
  return {
    animation: style.animationName,
    mask: (style.webkitMaskImage || style.maskImage).slice(0, 22),
  };
});
await page.emulateMedia({ reducedMotion: 'reduce' });
const reduced = await page.evaluate(
  () => getComputedStyle(document.querySelector('#zen-current-pin .flag-wave')).animationName,
);

console.log(`in-hand wave: animation=${wave.animation}, mask=${wave.mask}...`);
console.log(`reduced-motion wave animation: ${reduced}`);
console.log(`197 planted: count=${timing.count}, visible=${timing.visible}`);
console.log(
  `update: median ${timing.median.toFixed(3)} ms, p95 ${timing.p95.toFixed(3)} ms, max ${timing.max.toFixed(3)} ms`,
);
if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log('no page errors');
}
await browser.close();
