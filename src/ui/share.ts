// The share card: a flat 1080x1350 poster of the finished globe. The globe is drawn
// by a second offscreen renderer (the live canvas is never touched) and the planted
// flags are painted from the same toothpick rasters the DOM pins use.
import { formatTime } from '../game/run';
import { PIN } from '../globe/pins';
import type { Level, LonLat, View } from '../types';

export const CARD = {
  width: 1080,
  height: 1350,
  globeHeight: 1000,
  // Europe fills the frame: at this zoom the whole continent, Iceland to Cyprus, is
  // on the near side and every flag in a normal run is visible.
  view: { lon: 15, lat: 52, zoom: 0.85 } as View,
};
export const INSET = {
  max: 4,
  diameter: 168,
  radius: 84,
  gap: 24,
  y: 876, // a row above the card text, over the globe's quiet southern band
  zoom: 1.1, // the globe fills most of the circle, so it reads as a little planet
  cloth: 28, // planted flag cloth height inside an inset
} as const;
const CREAM = '#f6ead0';
const YELLOW = '#ffb020';
const SPACE = '#02040a';
const CLOTH_PX = 34; // planted flag cloth height on the card
const LABEL: Record<Level, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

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

type CardGlobe = {
  renderCard(
    width: number,
    height: number,
    view: View,
  ): {
    canvas: HTMLCanvasElement;
    project(p: LonLat): { x: number; y: number; visible: boolean };
  };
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

export async function buildCard(opts: {
  globe: CardGlobe;
  marks: { code: string; at: LonLat }[];
  pinImage(code: string): Promise<string>;
  name(code: string): string;
  totalMs: number;
  level: Level;
  misses: number;
  seed: string;
}): Promise<Blob> {
  // The card is rasterised after fonts are ready so Fraunces and Figtree are real.
  await document.fonts.ready;
  await Promise.all([
    document.fonts.load(`800 140px Fraunces`),
    document.fonts.load(`800 36px Figtree`),
    document.fonts.load(`500 36px Figtree`),
  ]);

  const { canvas: globeCanvas, project } = opts.globe.renderCard(
    CARD.width,
    CARD.globeHeight,
    CARD.view,
  );
  const card = document.createElement('canvas');
  card.width = CARD.width;
  card.height = CARD.height;
  const x = card.getContext('2d')!;
  x.fillStyle = SPACE;
  x.fillRect(0, 0, card.width, card.height);
  x.drawImage(globeCanvas, 0, 0, CARD.width, CARD.globeHeight);
  // Fade the globe's lower edge into the flat space band so the image has no hard cut.
  const fade = x.createLinearGradient(0, CARD.globeHeight - 130, 0, CARD.globeHeight);
  fade.addColorStop(0, 'rgba(2, 4, 10, 0)');
  fade.addColorStop(1, SPACE);
  x.fillStyle = fade;
  x.fillRect(0, CARD.globeHeight - 130, CARD.width, 130);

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
  drawInsets(x, opts.globe, outside, opts.name);
  for (const pin of inside) {
    const h = PIN.height * scale;
    const w = h * (pin.img.naturalWidth / pin.img.naturalHeight);
    x.drawImage(pin.img, pin.x - PIN.tipX * scale, pin.y - h, w, h);
  }

  x.fillStyle = CREAM;
  x.textBaseline = 'alphabetic';
  x.font = '800 64px Fraunces';
  x.fillText('Terrapin', 64, 1075);
  x.font = '800 140px Fraunces';
  x.fillText(formatTime(opts.totalMs), 60, 1205);

  const level = LABEL[opts.level];
  x.font = '800 36px Figtree';
  x.fillStyle = YELLOW;
  x.fillText(level, 64, 1265);
  x.font = '500 36px Figtree';
  x.fillStyle = CREAM;
  const misses = `${opts.misses} ${opts.misses === 1 ? 'miss' : 'misses'}`;
  x.fillText(`\u00b7 ${misses}`, 64 + x.measureText(level).width + 16, 1265);

  x.globalAlpha = 0.6;
  x.font = '500 24px Figtree';
  x.fillText(`seed ${opts.seed}`, 64, 1320, CARD.width - 128);
  x.globalAlpha = 1;

  return new Promise<Blob>((resolve, reject) => {
    card.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('share card: PNG failed'))),
      'image/png',
    );
  });
}

function drawInsets(
  x: CanvasRenderingContext2D,
  globe: CardGlobe,
  pins: { mark: { code: string; at: LonLat }; img: HTMLImageElement }[],
  name: (code: string) => string,
): void {
  if (pins.length === 0) return;
  const slots = insetCentres(pins.length);
  const scale = INSET.cloth / PIN.clothHeight;
  const h = PIN.height * scale;
  const r = INSET.radius;
  pins.slice(0, INSET.max).forEach((pin, i) => {
    const slot = slots[i];
    const mini = globe.renderCard(INSET.diameter, INSET.diameter, {
      lon: pin.mark.at[0],
      lat: pin.mark.at[1],
      zoom: INSET.zoom,
    });
    x.save();
    x.beginPath();
    x.arc(slot.x, slot.y, r, 0, Math.PI * 2);
    x.clip();
    x.drawImage(mini.canvas, slot.x - r, slot.y - r, INSET.diameter, INSET.diameter);
    x.restore();

    // A yellow ring and a cream hairline: a small keepsake, not a map annotation.
    x.lineWidth = 5;
    x.strokeStyle = YELLOW;
    x.beginPath();
    x.arc(slot.x, slot.y, r - 2.5, 0, Math.PI * 2);
    x.stroke();
    x.lineWidth = 1.5;
    x.strokeStyle = CREAM;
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
    x.fillStyle = 'rgba(2, 4, 10, 0.74)';
    x.beginPath();
    x.roundRect(slot.x - textW / 2 - 10, pillTop, textW + 20, pillH, pillH / 2);
    x.fill();
    x.fillStyle = CREAM;
    x.fillText(label, slot.x, pillTop + 21, INSET.diameter - 28);
  });
  if (pins.length > INSET.max) {
    x.textAlign = 'center';
    x.font = '800 30px Figtree';
    x.fillStyle = YELLOW;
    x.fillText(`+${pins.length - INSET.max} more`, CARD.width / 2, CARD.globeHeight + 34);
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
