// Toothpick flags in the Atlas look, ported from the owner's mockup: a wooden pick
// with a pointed tip, cloth drawn in slices with folds. Each flag is rendered ONCE
// per code onto a canvas (rasterised at a fixed pixel size first: iOS Safari draws
// garbage when slicing an SVG without pixel size), cached as a data URL, and the DOM
// pins only ever move — no per-frame redrawing. The folds are static, so there is no
// motion at all, under prefers-reduced-motion or otherwise (except the guarded
// miss bounce).
import type { LonLat, View } from '../types';

type PinGlobe = {
  getView(): View;
  project(p: LonLat): { x: number; y: number; visible: boolean };
  onReset(cb: () => void): void;
};

const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// One base render for every pin; CSS scales it. The tip is at pixel (3, PIN_H).
const CLOTH_H = 54;
const PIN_H = 120;
const TIP_X = 3;
const RES = 3; // canvas pixels per CSS px: sharp on phone screens
const SQUARE = ['ch', 'va'];

// Planted pin cloth height at a given zoom: readable up close, small when surveying.
const clothPx = (zoom: number): number => Math.max(10, Math.min(64, 2.8 / zoom));

const rasterCache = new Map<string, Promise<HTMLCanvasElement>>();
const pinCache = new Map<string, Promise<string>>();

function flagRaster(code: string): Promise<HTMLCanvasElement> {
  const cached = rasterCache.get(code);
  if (cached) return cached;
  const done = new Promise<HTMLCanvasElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      // fixed pixel size BEFORE any slicing (the iOS Safari SVG-slicing bug)
      const c = document.createElement('canvas');
      const square = SQUARE.includes(code.toLowerCase());
      c.width = square ? 192 : 256;
      c.height = 192;
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      resolve(c);
    };
    img.onerror = () => reject(new Error(`flag ${code} failed to load`));
    img.src = `flags/${code.toLowerCase()}.svg`;
  });
  rasterCache.set(code, done);
  return done;
}

// The owner's pin(): wood gradient, pointed tip, cloth sliced with folds and shading.
function drawPin(x: CanvasRenderingContext2D, raster: HTMLCanvasElement): void {
  const w = Math.round((CLOTH_H * raster.width) / raster.height);

  x.save();
  x.shadowColor = '#0009';
  x.shadowBlur = 8 * RES; // shadows ignore the canvas transform
  x.shadowOffsetX = 4 * RES;
  x.shadowOffsetY = 5 * RES;
  const wood = x.createLinearGradient(TIP_X - 3, 0, TIP_X + 3, 0);
  wood.addColorStop(0, '#8a6234');
  wood.addColorStop(0.45, '#f0d29b');
  wood.addColorStop(1, '#a2763f');
  x.fillStyle = wood;
  x.beginPath();
  x.moveTo(TIP_X - 3, 1);
  x.lineTo(TIP_X + 3, 1);
  x.lineTo(TIP_X + 3, PIN_H - 16);
  x.lineTo(TIP_X, PIN_H);
  x.lineTo(TIP_X - 3, PIN_H - 16);
  x.closePath();
  x.fill();
  x.restore();

  const cloth = document.createElement('canvas');
  cloth.width = w * RES;
  cloth.height = (CLOTH_H + 12) * RES;
  const g = cloth.getContext('2d')!;
  g.scale(RES, RES);
  for (let i = 0; i < w; i += 1 / RES) {
    const t = i / w;
    const dy = 6 + Math.sin(t * 7.5) * 4.5 * t;
    const slope = Math.cos(t * 7.5) * Math.min(1, t * 2);
    g.drawImage(raster, t * raster.width, 0, raster.width / (w * RES), raster.height, i, dy, 1.4 / RES, CLOTH_H);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = slope > 0 ? `rgba(0,0,0,${0.28 * slope})` : `rgba(255,255,255,${-0.2 * slope})`;
    g.fillRect(i, dy, 1 / RES, CLOTH_H);
    g.globalCompositeOperation = 'source-over';
  }
  x.save();
  x.shadowColor = '#0008';
  x.shadowBlur = 10 * RES;
  x.shadowOffsetY = 5 * RES;
  x.drawImage(cloth, TIP_X + 2, 4, w, CLOTH_H + 12);
  x.restore();
}

/** The full toothpick for a flag as a data URL, rendered once and cached per code. */
function pinUrl(code: string): Promise<string> {
  const cached = pinCache.get(code);
  if (cached) return cached;
  const done = flagRaster(code).then((raster) => {
    const w = Math.round((CLOTH_H * raster.width) / raster.height);
    const c = document.createElement('canvas');
    c.width = (w + 6) * RES;
    c.height = PIN_H * RES;
    const x = c.getContext('2d')!;
    x.scale(RES, RES);
    drawPin(x, raster);
    return c.toDataURL('image/png');
  });
  pinCache.set(code, done);
  return done;
}

/** The same pre-rendered toothpick the DOM pins use, for drawing into the share card. */
export function pinImage(code: string): Promise<string> {
  return pinUrl(code);
}

// Design-space geometry of one pin, so the card can place its tip exactly.
export const PIN = { tipX: TIP_X, height: PIN_H, clothHeight: CLOTH_H } as const;

export function createPins(
  globe: PinGlobe,
  opts: { root?: HTMLElement; idPrefix?: string } = {},
): {
  setCurrent(code: string | null, name?: string): void;
  plant(code: string, at: LonLat, wobble?: boolean): void;
  bounce(): void;
  lift(): void;
  clear(): void;
  update(): void;
  count(): number;
} {
  const root = opts.root ?? document.querySelector<HTMLElement>('#app')!;
  const prefix = opts.idPrefix ?? '';
  const layer = document.createElement('div');
  layer.id = `${prefix}pins`;
  layer.className = 'pins';
  root.append(layer);

  const mount = (code: string, alt: string): HTMLImageElement => {
    const img = document.createElement('img');
    img.alt = alt;
    img.decoding = 'async';
    void pinUrl(code).then((url) => {
      img.src = url;
    });
    return img;
  };

  const makePin = (code: string): HTMLElement => {
    const el = document.createElement('div');
    el.className = 'pin';
    el.append(mount(code, ''));
    return el;
  };

  // The flag in hand: the same toothpick at full size, tip pointing at the dot.
  const current = document.createElement('div');
  current.id = `${prefix}current-pin`;
  current.className = 'current-pin';
  let currentImg: HTMLImageElement | null = null;
  const nameEl = document.createElement('div');
  nameEl.id = `${prefix}flag-name`;
  nameEl.className = 'flag-name';
  layer.append(current, nameEl);

  const planted: { at: LonLat; el: HTMLElement }[] = [];

  const clearAll = (): void => {
    for (const p of planted) p.el.remove();
    planted.length = 0;
    current.style.display = 'none';
    currentImg?.remove();
    currentImg = null;
    nameEl.textContent = '';
  };
  globe.onReset(clearAll);

  return {
    setCurrent(code, name) {
      if (code === null) {
        current.style.display = 'none';
        currentImg?.remove();
        currentImg = null;
        nameEl.textContent = '';
        return;
      }
      // a fresh <img> per flag: no stale raster of the previous flag can linger
      currentImg?.remove();
      currentImg = mount(code, name ?? '');
      current.append(currentImg);
      current.style.display = '';
      nameEl.textContent = name ?? '';
    },
    plant(code, at, wobble = false) {
      const el = makePin(code);
      layer.append(el);
      if (wobble && !reducedMotion()) el.classList.add('wobble');
      planted.push({ at, el });
    },
    bounce() {
      if (reducedMotion()) return; // no motion under prefers-reduced-motion
      current.classList.remove('bounce');
      void current.offsetWidth; // restart the CSS animation
      current.classList.add('bounce');
    },
    lift() {
      // Zen's miss: the flag rises and settles back, never leaving the dot.
      if (reducedMotion()) return;
      current.classList.remove('lift');
      void current.offsetWidth;
      current.classList.add('lift');
    },
    clear: clearAll,
    count() {
      return planted.length;
    },
    update() {
      const scale = clothPx(globe.getView().zoom) / CLOTH_H;
      layer.style.setProperty('--pin-scale', String(scale));
      const pts = planted.map((p) => {
        const { x, y, visible } = globe.project(p.at);
        return { p, x, y, visible };
      });
      // Splay: push pairs that crowd each other apart along their own axis.
      const sep = clothPx(globe.getView().zoom) * 1.2;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        if (!a.visible) continue;
        for (let j = i + 1; j < pts.length; j++) {
          const b = pts[j];
          if (!b.visible) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy);
          if (d >= sep || d === 0) continue;
          const push = (sep - d) / 2;
          const ux = dx / d;
          const uy = dy / d;
          a.x -= ux * push;
          a.y -= uy * push;
          b.x += ux * push;
          b.y += uy * push;
        }
      }
      for (const pt of pts) {
        pt.p.el.style.display = pt.visible ? '' : 'none';
        // translate so the tip pixel (3, 120) lands on the projected point
        pt.p.el.style.transform = `translate(${pt.x - TIP_X}px, ${pt.y - PIN_H}px) scale(var(--pin-scale, 1))`;
      }
    },
  };
}
