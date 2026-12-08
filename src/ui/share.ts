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
const CREAM = '#f6ead0';
const YELLOW = '#ffb020';
const SPACE = '#02040a';
const CLOTH_PX = 34; // planted flag cloth height on the card
const LABEL: Record<Level, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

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
  const pins = await Promise.all(
    opts.marks.map(async (mark) => {
      const at = project(mark.at);
      const img = await image(await opts.pinImage(mark.code));
      return { img, at };
    }),
  );
  for (const { img, at } of pins) {
    if (!at.visible) continue;
    const h = PIN.height * scale;
    const w = h * (img.naturalWidth / img.naturalHeight);
    x.drawImage(img, at.x - PIN.tipX * scale, at.y - h, w, h);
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
