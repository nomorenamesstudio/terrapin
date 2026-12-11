// The share card: a flat 1080x1920 story poster of the finished run. Regions use a globe
// drawn by a second offscreen renderer; World uses a flat atlas so all active flags fit.
// The live canvas is never touched and the flags come from the same toothpick rasters
// the DOM pins use.
import { fmtTime, plural, t } from '../i18n';
import { PIN } from '../globe/pins';
import { REGION_CARD, REGION_LABEL } from '../regions';
import type { Region } from '../regions';
import type { Country, Level, LonLat, View } from '../types';

export const CARD = {
  width: 1080,
  height: 1920,
  globeHeight: 1350,
};
// The World card is a flat atlas, not a globe: every active flag has to fit. A 2:1
// world map is a thin strip on a 9:16 card, so it is cut in two 180-degree halves
// stacked one above the other: Europe, Africa, Asia and Australia on top; the Pacific
// and the Americas below. The cut runs through the Atlantic (25 W) and the Pacific (155 E).
export const WORLD_MAP = {
  x: 0,
  width: CARD.width, // 180 degrees of longitude
  height: 600, // from TOP to BOTTOM latitude, slightly squashed
  top: 78,
  bottom: -56, // no Antarctica: nothing to plant there
  cloth: 16, // flag cloth height on the flat map
  pinHeight: 36, // the pin above its tip, so flags never leave their half
  gap: 22, // nearest two flag tips may be
} as const;
export const WORLD_BANDS = [
  { west: -25, y: 70 },
  { west: 155, y: 694 },
] as const;
type Band = { x: number; y: number; width: number; height: number };
export function bandRect(band: 0 | 1): Band {
  return { x: WORLD_MAP.x, y: WORLD_BANDS[band].y, width: WORLD_MAP.width, height: WORLD_MAP.height };
}
/** Which half of the World card a longitude falls in. */
export function worldBand(lon: number): 0 | 1 {
  return (((lon - WORLD_BANDS[0].west) % 360) + 360) % 360 < 180 ? 0 : 1;
}
export const INSET = {
  max: 4,
  diameter: 168,
  radius: 84,
  gap: 24,
  y: 1130, // a row above the card text, over the globe's quiet southern band
  zoom: 1.1, // the globe fills most of the circle, so it reads as a little planet
  cloth: 28, // planted flag cloth height inside an inset
} as const;
/** The player's card choice: theme and globe style (starts as the run's live style). */
export type CardLook = { theme: 'dark' | 'light'; style: 'atlas' | 'lowpoly' | 'cork' };
export const DEFAULT_LOOK: CardLook = { theme: 'dark', style: 'atlas' };

type Palette = { bg: string; clear: string; text: string; accent: string; pill: string; line: string };
const PALETTE: Record<CardLook['theme'], Palette> = {
  dark: {
    bg: '#02040a',
    clear: 'rgba(2, 4, 10, 0)',
    text: '#f6ead0',
    accent: '#ffb020',
    pill: 'rgba(2, 4, 10, 0.74)',
    line: 'rgba(246, 234, 208, 0.22)',
  },
  light: {
    bg: '#dcecf3',
    clear: 'rgba(220, 236, 243, 0)',
    text: '#241708',
    accent: '#8a4b00',
    pill: 'rgba(246, 234, 208, 0.88)',
    line: 'rgba(36, 23, 8, 0.22)',
  },
};
const CLOTH_PX = 34; // planted flag cloth height on the card
const LABEL: Record<Level, string> = {
  easy: t('level.easy'),
  medium: t('level.medium'),
  hard: t('level.hard'),
};

/** Split flags into those actually drawn on the card and those needing an inset. */
export function partitionMarks<T extends { x: number; y: number; visible: boolean }>(
  marks: T[],
  width = CARD.width,
  height = CARD.globeHeight,
): { inside: T[]; outside: T[] } {
  const inside: T[] = [];
  const outside: T[] = [];
  for (const mark of marks) {
    const onCard = mark.visible && mark.x >= 0 && mark.x <= width && mark.y >= 0 && mark.y <= height;
    (onCard ? inside : outside).push(mark);
  }
  return { inside, outside };
}

/** Centres of a centred row of up to four insets; the extras are named in a caption. */
export function insetCentres(count: number): { x: number; y: number }[] {
  const n = Math.min(count, INSET.max);
  if (n === 0) return [];
  const step = INSET.diameter + INSET.gap;
  const total = n * INSET.diameter + (n - 1) * INSET.gap;
  const first = (CARD.width - total) / 2 + INSET.radius;
  return Array.from({ length: n }, (_, i) => ({ x: first + i * step, y: INSET.y }));
}

/** World needs the flat atlas; every other region keeps the globe card. */
export function worldCardMode(region: Region): 'flat' | 'globe' {
  return region === 'world' ? 'flat' : 'globe';
}

/**
 * Plate carree into one half of the World card (its own half unless `band` is given).
 * Longitudes just past a half's edge land just outside it, so outlines crossing the
 * cut stay continuous and are clipped, never drawn across the map.
 */
export function flatProject(p: LonLat, band: 0 | 1 = worldBand(p[0])): { x: number; y: number } {
  const dl = ((((p[0] - WORLD_BANDS[band].west + 90) % 360) + 360) % 360) - 90;
  const lat = Math.max(WORLD_MAP.bottom, Math.min(WORLD_MAP.top, p[1]));
  return {
    x: WORLD_MAP.x + (dl / 180) * WORLD_MAP.width,
    y: WORLD_BANDS[band].y + ((WORLD_MAP.top - lat) / (WORLD_MAP.top - WORLD_MAP.bottom)) * WORLD_MAP.height,
  };
}

/**
 * Places every flag on the flat map without hiding any: the exact spot when it is
 * free, otherwise the nearest free slot on a deterministic grid. Returns the same
 * order as the input so the card can draw the leader lines.
 */
export function layoutWorldMarks<T extends { x: number; y: number }>(
  marks: T[],
  area: Band = bandRect(0),
): (T & { x: number; y: number })[] {
  const minX = area.x + 4;
  const maxX = area.x + area.width - 4;
  const minY = area.y + WORLD_MAP.pinHeight;
  const maxY = area.y + area.height - 4;
  const gap = WORLD_MAP.gap;
  const stepX = gap;
  const stepY = gap * 1.55;
  const placed: { x: number; y: number }[] = [];
  const out = new Array<T & { x: number; y: number }>(marks.length);
  const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
  const free = (x: number, y: number): boolean =>
    placed.every((p) => Math.hypot(p.x - x, p.y - y) >= gap);

  // Place the marks in reading order so a dense cluster fills predictably, then put
  // the results back in the caller's order.
  const order = marks
    .map((_, i) => i)
    .sort((a, b) => marks[a].y - marks[b].y || marks[a].x - marks[b].x);
  for (const index of order) {
    const mark = marks[index];
    const x0 = clamp(mark.x, minX, maxX);
    const y0 = clamp(mark.y, minY, maxY);
    let x = x0;
    let y = y0;
    if (!free(x, y)) {
      let found = false;
      for (let r = 1; r <= 80 && !found; r++) {
        for (let dy = -r; dy <= r && !found; dy++)
          for (let dx = -r; dx <= r && !found; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const cx = x0 + dx * stepX;
            const cy = y0 + dy * stepY;
            if (cx < minX || cx > maxX || cy < minY || cy > maxY) continue;
            if (!free(cx, cy)) continue;
            x = cx;
            y = cy;
            found = true;
          }
      }
    }
    placed.push({ x, y });
    out[index] = { ...mark, x, y };
  }
  return out;
}

type CardGlobe = {
  // A renderer may need to load a globe (Cork) before it can draw, so the card
  // awaits the renderer each time.
  renderCard(
    width: number,
    height: number,
    view: View,
    look?: CardLook,
  ): Promise<{
    canvas: HTMLCanvasElement;
    project(p: LonLat): { x: number; y: number; visible: boolean };
  }>;
};

const images = new Map<string, Promise<HTMLImageElement>>();
function image(url: string): Promise<HTMLImageElement> {
  const cached = images.get(url);
  if (cached) return cached;
  const done = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('share card: flag failed to load'));
    img.src = url;
  });
  images.set(url, done);
  return done;
}

type CardText = {
  totalMs: number;
  level: Level;
  region: Region;
  total: number;
  misses: number;
  seed: string;
};

export async function buildCard(opts: {
  globe: CardGlobe;
  marks: { code: string; at: LonLat }[];
  pinImage(code: string): Promise<string>;
  name(code: string): string;
  countries?: Country[]; // all land, for the flat World map
  totalMs: number;
  level: Level;
  region: Region;
  total: number;
  misses: number;
  seed: string;
  look?: CardLook;
}): Promise<Blob> {
  const look = opts.look ?? DEFAULT_LOOK;
  const p = PALETTE[look.theme];
  // The card is rasterised after fonts are ready so Fraunces and Figtree are real.
  await document.fonts.ready;
  await Promise.all([
    document.fonts.load(`800 140px Fraunces`),
    document.fonts.load(`800 36px Figtree`),
    document.fonts.load(`500 36px Figtree`),
  ]);

  const card = document.createElement('canvas');
  card.width = CARD.width;
  card.height = CARD.height;
  const x = card.getContext('2d')!;
  x.fillStyle = p.bg;
  x.fillRect(0, 0, card.width, card.height);

  if (worldCardMode(opts.region) === 'flat' && opts.countries?.length) {
    await drawFlatWorld(x, opts, p);
  } else {
    const { canvas: globeCanvas, project } = await opts.globe.renderCard(
      CARD.width,
      CARD.globeHeight,
      REGION_CARD[opts.region],
      look,
    );
    x.drawImage(globeCanvas, 0, 0, CARD.width, CARD.globeHeight);
    // Fade the globe's lower part into the text band over a long, eased ramp so there
    // is no visible edge.
    const FADE = 520;
    const top = CARD.globeHeight - FADE;
    const fade = x.createLinearGradient(0, top, 0, CARD.globeHeight);
    for (const [at, a] of [[0, 0], [0.25, 0.08], [0.5, 0.3], [0.7, 0.6], [0.85, 0.85], [1, 1]] as const)
      fade.addColorStop(at, withAlpha(p.bg, a));
    x.fillStyle = fade;
    x.fillRect(0, top, CARD.width, FADE);

    const scale = CLOTH_PX / PIN.clothHeight;
    const placed = await Promise.all(
      opts.marks.map(async (mark) => {
        const { x: px, y: py, visible } = project(mark.at);
        const img = await image(await opts.pinImage(mark.code));
        return { mark, img, x: px, y: py, visible };
      }),
    );
    const { inside, outside } = partitionMarks(placed);

    // Far-away flags get their own little planet, drawn first so a European flag can
    // never be covered by an inset.
    await drawInsets(x, opts.globe, outside, opts.name, look, p);
    for (const pin of inside) {
      const h = PIN.height * scale;
      const w = h * (pin.img.naturalWidth / pin.img.naturalHeight);
      x.drawImage(pin.img, pin.x - PIN.tipX * scale, pin.y - h, w, h);
    }
  }

  drawCardText(x, opts, p);

  return new Promise<Blob>((resolve, reject) => {
    card.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('share card: PNG failed'))),
      'image/png',
    );
  });
}

/** A '#rrggbb' colour with the given alpha. */
function withAlpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

function drawCardText(x: CanvasRenderingContext2D, opts: CardText, p: Palette): void {
  x.fillStyle = p.text;
  x.textBaseline = 'alphabetic';
  x.textAlign = 'left';
  x.font = '800 64px Fraunces';
  x.fillText('Terrapin', 64, 1380);
  x.font = '800 140px Fraunces';
  x.fillText(fmtTime(opts.totalMs), 60, 1505);

  const level = t('share.cardLevel', {
    region: REGION_LABEL[opts.region],
    level: LABEL[opts.level],
    flags: plural('end.flags', opts.total),
  });
  x.font = '800 36px Figtree';
  x.fillStyle = p.accent;
  x.fillText(level, 64, 1562);
  x.font = '500 36px Figtree';
  x.fillStyle = p.text;
  const misses = plural('end.miss', opts.misses);
  x.fillText(t('share.misses', { misses }), 64 + x.measureText(level).width + 16, 1562);

  x.globalAlpha = 0.9;
  x.font = '800 36px Figtree';
  x.fillText('terrapin.nomorenames.studio', 64, 1616, CARD.width - 128);
  x.globalAlpha = 0.55;
  x.font = '500 24px Figtree';
  x.fillText(t('share.seed', { seed: opts.seed }), 64, 1662, CARD.width - 128);
  x.globalAlpha = 1;
}

// The World card: the same atlas terrain flattened, with all active flags planted small
// enough to fit. No insets: every flag is on the map.
async function drawFlatWorld(
  x: CanvasRenderingContext2D,
  opts: {
    marks: { code: string; at: LonLat }[];
    pinImage(code: string): Promise<string>;
    countries?: Country[];
  },
  p: Palette,
): Promise<void> {
  const [ocean, landTex] = await Promise.all([
    image(new URL('textures/ocean.jpg', document.baseURI).href),
    image(new URL('textures/land.jpg', document.baseURI).href),
  ]);
  const countries = opts.countries ?? [];
  const texTop = WORLD_MAP.top - 90; // the textures cover 90 N to 90 S, 180 W to 180 E
  const degY = WORLD_MAP.height / (WORLD_MAP.top - WORLD_MAP.bottom);
  const degX = WORLD_MAP.width / 180;

  for (const band of [0, 1] as const) {
    const r = bandRect(band);
    const land = new Path2D();
    const grey = new Path2D();
    for (const c of countries) {
      const path = c.playable ? land : grey;
      for (const poly of c.polygons)
        for (const ring of poly) {
          // Unwrap the ring so it never jumps 360 degrees inside a half (Canada, Russia),
          // then add it at -360, 0 and +360 degrees: whichever copy falls in the half shows.
          let prev = 0;
          const pts = ring.map((pt, i) => {
            const q = flatProject(pt, band);
            if (i > 0) {
              const span = 360 * degX;
              while (q.x - prev > span / 2) q.x -= span;
              while (prev - q.x > span / 2) q.x += span;
            }
            prev = q.x;
            return q;
          });
          for (const shift of [-360 * degX, 0, 360 * degX]) {
            pts.forEach((q, i) => (i === 0 ? path.moveTo(q.x + shift, q.y) : path.lineTo(q.x + shift, q.y)));
            path.closePath();
          }
        }
    }
    // Where 180 W of the equirectangular textures lands in this half; drawn three times
    // so the half is covered whichever side of the antimeridian it sits.
    const x0 = r.x + (((-180 - WORLD_BANDS[band].west) % 360) - 360) * degX;
    const y0 = r.y + texTop * degY;
    const paint = (img: HTMLImageElement): void => {
      for (let k = 0; k < 4; k++) x.drawImage(img, x0 + k * 360 * degX, y0, 360 * degX, 180 * degY);
    };

    x.save();
    x.beginPath();
    x.roundRect(r.x + 24, r.y, r.width - 48, r.height, 28);
    x.clip();
    paint(ocean);
    for (const path of [land, grey]) {
      x.save();
      x.clip(path);
      paint(landTex);
      if (path === grey) {
        x.fillStyle = 'rgba(78, 84, 82, 0.55)';
        x.fillRect(r.x, r.y, r.width, r.height);
      }
      x.restore();
    }
    x.strokeStyle = 'rgba(92, 69, 41, 0.75)';
    x.lineWidth = 1;
    x.stroke(land);
    x.stroke(grey);
    x.restore();

    x.strokeStyle = p.line;
    x.lineWidth = 1;
    x.beginPath();
    x.roundRect(r.x + 24.5, r.y + 0.5, r.width - 49, r.height - 1, 28);
    x.stroke();
  }

  const placed = ([0, 1] as const).flatMap((band) =>
    layoutWorldMarks(
      opts.marks
        .filter((mark) => worldBand(mark.at[0]) === band)
        .map((mark) => ({ ...mark, ...flatProject(mark.at) })),
      { ...bandRect(band), x: bandRect(band).x + 24, width: bandRect(band).width - 48 },
    ),
  );
  const scale = WORLD_MAP.cloth / PIN.clothHeight;
  const h = PIN.height * scale;
  const pins = await Promise.all(
    placed.map(async (mark) => ({ mark, img: await image(await opts.pinImage(mark.code)) })),
  );
  for (const { mark, img } of pins) {
    const anchor = flatProject(mark.at);
    if (Math.hypot(anchor.x - mark.x, anchor.y - mark.y) > 4) {
      x.strokeStyle = p.line;
      x.lineWidth = 0.8;
      x.beginPath();
      x.moveTo(anchor.x, anchor.y);
      x.lineTo(mark.x, mark.y - h * 0.35);
      x.stroke();
    }
    const w = h * (img.naturalWidth / img.naturalHeight);
    x.drawImage(img, mark.x - PIN.tipX * scale, mark.y - h, w, h);
  }
}

async function drawInsets(
  x: CanvasRenderingContext2D,
  globe: CardGlobe,
  pins: { mark: { code: string; at: LonLat }; img: HTMLImageElement }[],
  name: (code: string) => string,
  look: CardLook,
  p: Palette,
): Promise<void> {
  if (pins.length === 0) return;
  const slots = insetCentres(pins.length);
  const scale = INSET.cloth / PIN.clothHeight;
  const h = PIN.height * scale;
  const r = INSET.radius;
  for (let i = 0; i < Math.min(pins.length, INSET.max); i++) {
    const pin = pins[i];
    const slot = slots[i];
    const mini = await globe.renderCard(INSET.diameter, INSET.diameter, {
      lon: pin.mark.at[0],
      lat: pin.mark.at[1],
      zoom: INSET.zoom,
    }, look);
    x.save();
    x.beginPath();
    x.arc(slot.x, slot.y, r, 0, Math.PI * 2);
    x.clip();
    x.drawImage(mini.canvas, slot.x - r, slot.y - r, INSET.diameter, INSET.diameter);
    x.restore();

    // A yellow ring and a cream hairline: a small keepsake, not a map annotation.
    x.lineWidth = 5;
    x.strokeStyle = p.accent;
    x.beginPath();
    x.arc(slot.x, slot.y, r - 2.5, 0, Math.PI * 2);
    x.stroke();
    x.lineWidth = 1.5;
    x.strokeStyle = p.text;
    x.beginPath();
    x.arc(slot.x, slot.y, r - 6, 0, Math.PI * 2);
    x.stroke();

    const w = h * (pin.img.naturalWidth / pin.img.naturalHeight);
    x.drawImage(pin.img, slot.x - PIN.tipX * scale, slot.y - h, w, h);

    const label = name(pin.mark.code);
    x.textAlign = 'center';
    x.font = '800 21px Figtree';
    const textW = Math.min(x.measureText(label).width, INSET.diameter - 32);
    const pillH = 30;
    const pillTop = slot.y + 16;
    x.fillStyle = p.pill;
    x.beginPath();
    x.roundRect(slot.x - textW / 2 - 10, pillTop, textW + 20, pillH, pillH / 2);
    x.fill();
    x.fillStyle = p.text;
    x.fillText(label, slot.x, pillTop + 21, INSET.diameter - 28);
  }
  if (pins.length > INSET.max) {
    x.textAlign = 'center';
    x.font = '800 30px Figtree';
    x.fillStyle = p.accent;
    x.fillText(t('share.more', { n: pins.length - INSET.max }), CARD.width / 2, CARD.globeHeight - 40);
  }
  x.textAlign = 'left';
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
