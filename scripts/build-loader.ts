// Builds the loader art: a low-poly turning globe and one faceted waving flag per
// playable country. The loader only ever fetches the globe and ONE random flag, so a
// visit stays tiny; every flag is committed so the choice needs no runtime build.
import { mkdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { geoArea, geoContains } from 'd3-geo';
import sharp from 'sharp';
import { REGION_CODES } from '../src/regions.ts';
import type { WorldData } from '../src/types';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = `${ROOT}public/loader`;
const PLAYABLE = REGION_CODES.europe;

// ---- globe: the low-poly path from the owner's reference, tilted like the axis ----
const world: WorldData = JSON.parse(
  await readFile(`${ROOT}public/data/world.json`, 'utf8'),
);

const land: [number, number][][][] = [];
for (const c of world.countries)
  for (const poly of c.polygons) {
    const ring = poly[0];
    const area = geoArea({ type: 'Polygon', coordinates: [ring] });
    if (area < 0.0008 || area > 2 * Math.PI) continue;
    const step = Math.max(1, Math.floor(ring.length / Math.max(8, Math.sqrt(area) * 90)));
    const thin = ring.filter((_, i) => i % step === 0);
    if (thin.length < 4) continue;
    thin.push(thin[0]);
    land.push([thin]);
  }
const geo = { type: 'MultiPolygon' as const, coordinates: land };
const isLand = (p: [number, number]): boolean => p[1] < -68 || geoContains(geo, p);

function icosphere(levels: number): [number, number, number][][] {
  const t = (1 + Math.sqrt(5)) / 2;
  const unit = (v: number[]): [number, number, number] => {
    const l = Math.hypot(...v);
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const v = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map(unit);
  let f = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4],
    [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8],
    [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ].map((tri) => tri.map((i) => v[i]));
  for (let n = 0; n < levels; n++)
    f = f.flatMap(([a, b, c]) => {
      const m = (p: number[], q: number[]): [number, number, number] =>
        unit([p[0] + q[0], p[1] + q[1], p[2] + q[2]]);
      const ab = m(a, b);
      const bc = m(b, c);
      const ca = m(c, a);
      return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]];
    });
  return f;
}
const lonLat = ([x, y, z]: [number, number, number]): [number, number] => [
  (Math.atan2(x, z) * 180) / Math.PI,
  (Math.asin(y) * 180) / Math.PI,
];
const faces = icosphere(3).map((tri) => {
  const mid = [0, 1, 2].map((k) => (tri[0][k] + tri[1][k] + tri[2][k]) / 3);
  const l = Math.hypot(...mid);
  const p = lonLat(mid.map((x) => x / l) as [number, number, number]);
  return {
    pts: tri.map(lonLat),
    mid: mid.map((x) => x / l),
    p,
    kind:
      p[1] > 74
        ? 'ice'
        : isLand(p)
          ? Math.abs(p[1] - 24) < 11
            ? 'sand'
            : 'land'
          : 'sea',
  };
});
const COLOR: Record<string, [number, number, number]> = {
  sea: [66, 160, 204],
  land: [112, 190, 96],
  sand: [228, 198, 118],
  ice: [240, 240, 232],
};

const SIZE = 160;
const R = 75;
const C = SIZE / 2;
export const TILT = 23.4;
// The sheet's file name carries the frame count (globe-64.webp): a phone holding a cached
// sheet with another layout would otherwise show half frames under the new CSS.
const FRAMES = 64;
const COLS = 8;

// Screen offset of the tilted north pole from the globe's centre, for a globe shown
// at `shown` px (the 160px sprite frame holds a 150px globe). The bake leans the
// axis toward the viewer (pitch) and then rolls it by the same angle: the pole is
// R*ct*st left of centre and R*ct^2 above it.
export const poleOffset = (shown: number): { x: number; y: number } => {
  const r = (R / SIZE) * shown;
  const t = (TILT * Math.PI) / 180;
  const ct = Math.cos(t);
  const st = Math.sin(t);
  return { x: -r * ct * st, y: -r * ct * ct };
};

function lowpoly(turn: number): string {
  const rad = Math.PI / 180;
  const ct = Math.cos(TILT * rad);
  const st = Math.sin(TILT * rad);
  let svg = '';
  for (const f of faces) {
    const view = ([lon, lat]: [number, number]): [number, number, number] => {
      const l = (lon + turn) * rad;
      const q = lat * rad;
      const x = Math.cos(q) * Math.sin(l);
      const y = Math.sin(q);
      const z = Math.cos(q) * Math.cos(l);
      // Keep the existing lean toward the viewer, then roll the spinning globe about
      // the view axis so the North Pole sits left of top-centre and the spin runs
      // around that tilted axis.
      const y1 = y * ct - z * st;
      const z1 = y * st + z * ct;
      return [x * ct - y1 * st, x * st + y1 * ct, z1];
    };
    const n = view(f.p);
    if (n[2] < -0.02) continue;
    const light = Math.max(0, n[0] * -0.45 + n[1] * 0.5 + n[2] * 0.74);
    const jitter = ((Math.abs(f.mid[0] * 917 + f.mid[1] * 331 + f.mid[2] * 577)) % 1) * 0.1 - 0.05;
    const k = 0.5 + 0.62 * light + jitter;
    const fill = `rgb(${COLOR[f.kind]
      .map((c) => Math.min(255, Math.round(c * k)))
      .join(',')})`;
    const d = f.pts
      .map((p) => {
        const [x, y] = view(p);
        return `${(C + x * R).toFixed(1)},${(C - y * R).toFixed(1)}`;
      })
      .join(' ');
    svg += `<polygon points="${d}" fill="${fill}" stroke="${fill}" stroke-width=".8" stroke-linejoin="round"/>`;
  }
  return svg;
}

async function globeSheet(): Promise<number> {
  const rows = Math.ceil(FRAMES / COLS);
  let body = '';
  for (let i = 0; i < FRAMES; i++)
    body += `<g transform="translate(${(i % COLS) * SIZE},${Math.floor(i / COLS) * SIZE})">${lowpoly((i * 360) / FRAMES)}</g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${COLS * SIZE}" height="${rows * SIZE}">${body}</svg>`;
  const info = await sharp(Buffer.from(svg), { limitInputPixels: false })
    .webp({ quality: 50, alphaQuality: 70 })
    .toFile(`${OUT}/globe-64.webp`);
  console.log(`globe-64.webp ${info.width}x${info.height} ${info.size} bytes`);
  return info.size;
}

// ---- flag: the real flag art clipped into waving triangular facets ----
const FRAMES_F = 12;
const FH = 96;
const ART_H = 84;
const TOP = 6;
const COLS_F = 8;
const ROWS_F = 5;
const SQUARE = new Set(['ch', 'va']);

function flagSvg(code: string, art: Buffer): string {
  const square = SQUARE.has(code);
  const FW = square ? 96 : 112;
  const LEFT = square ? 6 : 0;
  const ART_W = square ? 84 : 112;
  const CW = ART_W / COLS_F;
  const CH = ART_H / ROWS_F;
  const data = `data:image/png;base64,${art.toString('base64')}`;
  let body = `<defs><image id="art" x="${LEFT}" y="${TOP}" width="${ART_W}" height="${ART_H}" href="${data}"/></defs>`;
  for (let f = 0; f < FRAMES_F; f++) {
    const phase = (f / FRAMES_F) * 2 * Math.PI;
    const wave = (i: number): number => Math.sin(i * 1.15 - phase) * 4.5 * (i / COLS_F);
    const xAt = (i: number): number =>
      LEFT + i * CW * (1 - 0.025 * Math.abs(Math.cos(i - phase)));
    const yAt = (i: number, j: number): number =>
      TOP + j * CH + wave(i) + (i && j % 3 ? ((i * 7 + j * 5) % 3) - 1 : 0);
    let frame = '';
    for (let i = 0; i < COLS_F; i++)
      for (let j = 0; j < ROWS_F; j++) {
        const p = [
          [xAt(i), yAt(i, j)],
          [xAt(i + 1), yAt(i + 1, j)],
          [xAt(i + 1), yAt(i + 1, j + 1)],
          [xAt(i), yAt(i, j + 1)],
        ];
        const id = `f${f}c${i}_${j}`;
        const pts = p.map((q) => `${q[0].toFixed(1)},${q[1].toFixed(1)}`).join(' ');
        frame += `<clipPath id="${id}"><polygon points="${pts}"/></clipPath>`;
        frame += `<g clip-path="url(#${id})"><use href="#art" x="${(p[0][0] - (LEFT + i * CW)).toFixed(1)}" y="${(p[0][1] - (TOP + j * CH)).toFixed(1)}"/></g>`;
        // Two triangular facets per cell; the wave's slope sets a light or dark wash.
        const tris =
          (i + j) % 2
            ? [[p[0], p[1], p[2]], [p[0], p[2], p[3]]]
            : [[p[0], p[1], p[3]], [p[1], p[2], p[3]]];
        const slope = wave(i) - wave(i + 1);
        tris.forEach((tri, k) => {
          const light = 1 + slope * 0.05 + (k ? -0.07 : 0.07);
          const dt = tri.map((q) => `${q[0].toFixed(1)},${q[1].toFixed(1)}`).join(' ');
          const wash = light > 1 ? `rgba(255,255,255,${(light - 1) * 1.4})` : `rgba(0,0,0,${(1 - light) * 1.6})`;
          frame += `<polygon points="${dt}" fill="${wash}" stroke="rgba(0,0,0,.12)" stroke-width=".4"/>`;
        });
      }
    body += `<g transform="translate(${f * FW},0)">${frame}</g>`;
  }
  const width = FRAMES_F * FW;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${FH}">${body}</svg>`;
}

async function flagSheet(code: string): Promise<number> {
  const square = SQUARE.has(code);
  const ART_W = square ? 84 : 112;
  const svg = await readFile(`${ROOT}public/flags/${code}.svg`, 'utf8');
  const art = await sharp(Buffer.from(svg))
    .resize(ART_W, ART_H, { fit: 'fill' })
    .png()
    .toBuffer();
  const info = await sharp(Buffer.from(flagSvg(code, art)))
    .webp({ quality: 82, alphaQuality: 90 })
    .toFile(`${OUT}/flags/${code}.webp`);
  return info.size;
}

async function main(): Promise<void> {
  await mkdir(`${OUT}/flags`, { recursive: true });
  const globeSize = await globeSheet();
  let total = globeSize;
  let biggest = { code: '', size: 0 };
  const sizes: number[] = [];
  for (const code of PLAYABLE) {
    const size = await flagSheet(code.toLowerCase());
    sizes.push(size);
    total += size;
    if (size > biggest.size) biggest = { code, size };
  }
  sizes.sort((a, b) => a - b);
  console.log(
    `flags ${sizes.length}: min ${sizes[0]}, median ${sizes[Math.floor(sizes.length / 2)]}, max ${biggest.size} (${biggest.code})`,
  );
  console.log(`one visit (globe + biggest flag): ${globeSize + biggest.size} bytes`);
  console.log(`all committed loader files: ${total} bytes`);
}

// run only as a script: tests import the pure helpers
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
