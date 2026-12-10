// Bakes the Zen/Cork loading globe from the real Cork renderer: 64 frames of the cork
// globe turning, tilted like the first-load loader (lean toward the viewer, then a roll),
// in the same 8x8 sheet of 160px frames, so the loader's CSS animates it unchanged.
// Run against the test build: npm run build:test, npx vite preview --outDir dist-test --port 4180,
// then node scripts/build-cork-loader.mjs
import sharp from 'sharp';
import { chromium } from 'playwright';

const URL_ = process.argv[2] ?? 'http://localhost:4180/';
const TILT = 23.4; // the roll, as on the first-load loader
// The camera's lean toward the viewer. Perspective pushes the pole toward the limb, so the
// lean is larger than the loader's orthographic 23.4 degrees to keep the pole on the disc.
const LEAN = 45;
const FRAMES = 64;
const COLS = 8;
const SIZE = 160;
const R = 75;

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 720, height: 720 }, deviceScaleFactor: 1 });
await page.addInitScript(() => {
  localStorage.setItem('terrapin.globeStyle', 'cork');
  localStorage.setItem('terrapin.theme', 'dark');
  localStorage.setItem('terrapin.region', 'world');
});
await page.goto(URL_);
await page.waitForSelector('#loader', { state: 'detached', timeout: 180000 });

const shoot = async (lon) =>
  page.evaluate(
    ([lon, lat]) => {
      const t = window.__terrapin;
      t.setView({ lon, lat, zoom: 3 });
      const url = t.snapshot(); // renders, so the camera is current before projecting
      return { url, pole: t.project([0, 90]) };
    },
    [lon, LEAN],
  );

// Crop box from the first frame's alpha: the disc and nothing else.
const first = await shoot(10);
const png0 = Buffer.from(first.url.split(',')[1], 'base64');
const { data, info } = await sharp(png0).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
let x0 = info.width, y0 = info.height, x1 = 0, y1 = 0;
for (let y = 0; y < info.height; y++)
  for (let x = 0; x < info.width; x++)
    if (data[(y * info.width + x) * 4 + 3] > 200) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
const D = Math.ceil(Math.max(x1 - x0, y1 - y0)) + 2;
const scale = (2 * R) / D;

const frames = [];
for (let k = 0; k < FRAMES; k++) {
  const { url } = k === 0 ? first : await shoot(10 - (k * 360) / FRAMES);
  const png = Buffer.from(url.split(',')[1], 'base64');
  const disc = await sharp(png)
    .extract({ left: Math.round(cx - D / 2), top: Math.round(cy - D / 2), width: D, height: D })
    .png()
    .toBuffer();
  // roll counter-clockwise so the pole sits left of top, as on the first-load loader
  const rolled = await sharp(disc).rotate(-TILT, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const meta = await sharp(rolled).metadata();
  const square = await sharp(rolled)
    .extract({ left: Math.round((meta.width - D) / 2), top: Math.round((meta.height - D) / 2), width: D, height: D })
    .resize(2 * R, 2 * R)
    .extend({ top: 5, bottom: 5, left: 5, right: 5, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  frames.push({ input: square, left: (k % COLS) * SIZE, top: Math.floor(k / COLS) * SIZE });
}
await sharp({ create: { width: COLS * SIZE, height: (FRAMES / COLS) * SIZE, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite(frames)
  .webp({ quality: 65, alphaQuality: 85 })
  .toFile('public/loader/cork-tilt.webp');

// The pole in the 150px shown frame (the 160px sprite is drawn at 150px).
const dx = first.pole.x - cx, dy = first.pole.y - cy;
const t = (TILT * Math.PI) / 180;
const rx = dx * Math.cos(t) + dy * Math.sin(t);
const ry = -dx * Math.sin(t) + dy * Math.cos(t);
const shown = 150 / SIZE;
console.log(`--pole-x: ${(SIZE / 2 + rx * scale) * shown}px; --pole-y: ${(SIZE / 2 + ry * scale) * shown}px; pole visible: ${first.pole.visible}`);
await browser.close();
