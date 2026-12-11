// Toothpick flags: a round, tapered wooden pick with grain and a needle point, and a
// woven cloth flag with soft folds, a glued hem at the stick and a contact shadow where
// it enters the globe. Each flag is rendered ONCE per code onto a canvas (rasterised at
// a fixed pixel size first: iOS Safari draws garbage when slicing an SVG without pixel
// size), cached as a data URL, and the DOM pins only ever move — no per-frame redrawing.
// Planted flags stay static at any count; only the single flag in hand gets a gentle
// moving sheen, and never under prefers-reduced-motion.
import type { LonLat, View } from '../types';
import {
  CLOTH_H,
  CLOTH_PAD,
  PIN_H,
  TIP_X,
  renderCloth,
  woodHalfWidth,
} from './pinart';
import { lonLatToVec } from './mesh';

type PinGlobe = {
  getView(): View;
  project(p: LonLat): { x: number; y: number; visible: boolean };
  onReset(cb: () => void): void;
};

const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// One base render for every pin; CSS scales it. The tip is at pixel (3, PIN_H).
const RES = 3; // canvas pixels per CSS px: sharp on phone screens
const SQUARE = ['ch', 'va'];
const CLOTH_LEFT = TIP_X - 2.15; // the cloth wraps the whole stick at the hoist
const CLOTH_TOP = 4;

// Planted pin cloth height at a given zoom: readable up close, small when surveying.
const clothPx = (zoom: number): number => Math.max(16, Math.min(80, 4.2 / zoom));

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

// Bake the woven cloth once per flag. The cloth includes its folds, weave, hem and a
// hue-preserving brightness correction, so drawing it later is a single drawImage.
function clothCanvas(raster: HTMLCanvasElement): { canvas: HTMLCanvasElement; width: number } {
  const w = Math.round((CLOTH_H * raster.width) / raster.height);
  const src = raster.getContext('2d')!.getImageData(0, 0, raster.width, raster.height);
  const art = renderCloth(src, w * RES, (CLOTH_H + CLOTH_PAD) * RES, CLOTH_H * RES, RES);
  const canvas = document.createElement('canvas');
  canvas.width = art.width;
  canvas.height = art.height;
  const g = canvas.getContext('2d')!;
  const pixels = g.createImageData(art.width, art.height);
  pixels.data.set(art.data);
  g.putImageData(pixels, 0, 0);
  return { canvas, width: w };
}

// Rounded, tapered toothpick with longitudinal grain, a soft specular line and a
// contact shadow where the needle point meets the globe.
function drawWood(x: CanvasRenderingContext2D, floating: boolean): void {
  x.save();
  // Offset a touch to the light's cast side, so this reads as a shadow on the globe
  // rather than a knob on the end of the pick.
  if (!floating) {
    const ground = x.createRadialGradient(TIP_X + 1.2, PIN_H - 1.4, 0.2, TIP_X + 1.2, PIN_H - 1.4, 6.2);
    ground.addColorStop(0, 'rgba(0,0,0,0.4)');
    ground.addColorStop(0.35, 'rgba(0,0,0,0.24)');
    ground.addColorStop(0.7, 'rgba(0,0,0,0.08)');
    ground.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = ground;
    x.beginPath();
    x.ellipse(TIP_X + 1.2, PIN_H - 1.4, 6.2, 2.6, 0, 0, Math.PI * 2);
    x.fill();
  }
  x.restore();

  const shaft = new Path2D();
  shaft.moveTo(TIP_X - woodHalfWidth(0), 0.6);
  for (let y = 0; y <= PIN_H; y += 0.75) shaft.lineTo(TIP_X - woodHalfWidth(y), y);
  for (let y = PIN_H; y >= 0; y -= 0.75) shaft.lineTo(TIP_X + woodHalfWidth(y), y);
  shaft.closePath();

  const wood = x.createLinearGradient(TIP_X - 2.5, 0, TIP_X + 2.5, 0);
  wood.addColorStop(0, '#4d2f12');
  wood.addColorStop(0.14, '#8b5a28');
  wood.addColorStop(0.28, '#c99c5e');
  wood.addColorStop(0.42, '#e8cd97');
  wood.addColorStop(0.55, '#d9b579');
  wood.addColorStop(0.72, '#a97b3e');
  wood.addColorStop(0.88, '#7a5223');
  wood.addColorStop(1, '#4a2d10');
  x.fillStyle = wood;
  x.fill(shaft);

  // Rounded, slightly darker end grain at the top of the pick.
  x.beginPath();
  x.ellipse(TIP_X, 0.9, 2.4, 0.9, 0, 0, Math.PI * 2);
  x.fillStyle = '#cfaa70';
  x.fill();
  x.strokeStyle = 'rgba(66,40,15,0.28)';
  x.lineWidth = 0.3;
  x.stroke();

  x.save();
  x.clip(shaft);
  const sheen = x.createLinearGradient(TIP_X - 1.6, 0, TIP_X + 0.2, 0);
  sheen.addColorStop(0, 'rgba(255,248,224,0)');
  sheen.addColorStop(0.5, 'rgba(255,248,224,0.22)');
  sheen.addColorStop(1, 'rgba(255,248,224,0)');
  x.fillStyle = sheen;
  x.fillRect(TIP_X - 2.6, 0, 5.2, PIN_H);

  // Grain follows the taper and fades into the point.
  const lines: [number, number, number, number][] = [
    [-1.25, 0.4, 0.24, 0.38],
    [-0.5, 4.1, 0.16, 0.28],
    [0.15, 1.7, 0.2, 0.32],
    [1.35, 2.9, 0.26, 0.34],
  ];
  for (const [offset, phase, alpha, width] of lines) {
    x.beginPath();
    for (let y = 0; y <= PIN_H; y += 1) {
      const taper = woodHalfWidth(y) / 2.45;
      const px = TIP_X + offset * taper + Math.sin(y * 0.16 + phase) * 0.26 * taper;
      if (y === 0) x.moveTo(px, y);
      else x.lineTo(px, y);
    }
    x.strokeStyle = `rgba(78,48,18,${alpha})`;
    x.lineWidth = width;
    x.stroke();
  }
  // one pale fibre down the lit crest
  x.beginPath();
  for (let y = 8; y <= PIN_H - 12; y += 1) {
    const px = TIP_X - 0.65 + Math.sin(y * 0.11 + 2.4) * 0.2;
    if (y === 8) x.moveTo(px, y);
    else x.lineTo(px, y);
  }
  x.strokeStyle = 'rgba(255,239,204,0.18)';
  x.lineWidth = 0.3;
  x.stroke();
  x.beginPath();
  x.ellipse(TIP_X + 0.55, 78, 0.55, 1.7, -0.15, 0, Math.PI * 2);
  x.strokeStyle = 'rgba(82,50,18,0.22)';
  x.lineWidth = 0.3;
  x.stroke();
  // The last few millimetres are inside the surface: keep the point in shadow.
  if (!floating) {
    const entering = x.createLinearGradient(0, 108, 0, PIN_H);
    entering.addColorStop(0, 'rgba(40,24,10,0)');
    entering.addColorStop(1, 'rgba(40,24,10,0.4)');
    x.fillStyle = entering;
    x.fillRect(TIP_X - 3, 108, 6, PIN_H - 108);
  }
  x.restore();
}

function drawPin(x: CanvasRenderingContext2D, cloth: HTMLCanvasElement, w: number, floating: boolean): void {
  drawWood(x, floating);
  // The flag casts a soft shadow on the globe (and on the top of its own stick).
  x.save();
  x.shadowColor = 'rgba(0,0,0,0.34)';
  x.shadowBlur = 5.5 * RES;
  x.shadowOffsetX = 1.2 * RES;
  x.shadowOffsetY = 2.2 * RES;
  x.drawImage(cloth, CLOTH_LEFT, CLOTH_TOP, w, CLOTH_H + CLOTH_PAD);
  x.restore();
}

// The woven cloth is the expensive part: bake it once per code for both pin variants.
const clothCache = new Map<string, Promise<{ canvas: HTMLCanvasElement; width: number }>>();
function clothFor(code: string): Promise<{ canvas: HTMLCanvasElement; width: number }> {
  let cloth = clothCache.get(code);
  if (!cloth) {
    cloth = flagRaster(code).then(clothCanvas);
    clothCache.set(code, cloth);
  }
  return cloth;
}

/** The full toothpick for a flag as an image URL, rendered once and cached per code. */
/** `floating` is the flag in hand: no contact shadow, it is not touching the globe. */
function pinUrl(code: string, floating = false): Promise<string> {
  const key = floating ? `${code}|float` : code;
  const cached = pinCache.get(key);
  if (cached) return cached;
  const done = clothFor(code).then(({ canvas: cloth, width: w }) => {
    const c = document.createElement('canvas');
    c.width = (w + 6) * RES;
    c.height = PIN_H * RES;
    const x = c.getContext('2d')!;
    x.scale(RES, RES);
    drawPin(x, cloth, w, floating);
    // toBlob encodes off the main thread; toDataURL would block it for every pin
    return new Promise<string>((resolve) =>
      c.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : c.toDataURL('image/png')), 'image/png'),
    );
  });
  pinCache.set(key, done);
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
  /** Bake the pins for flags coming up, so they appear the moment they are needed. */
  preload(codes: string[]): void;
  /** Resolves once these flags' pins are baked. */
  ready(codes: string[]): Promise<void>;
} {
  const root = opts.root ?? document.querySelector<HTMLElement>('#app')!;
  const prefix = opts.idPrefix ?? '';
  const layer = document.createElement('div');
  layer.id = `${prefix}pins`;
  layer.className = 'pins';
  root.append(layer);

  const mount = (code: string, alt: string, floating = false): HTMLImageElement => {
    const img = document.createElement('img');
    img.alt = alt;
    img.decoding = 'async';
    img.style.visibility = 'hidden'; // no alt-text placeholder while the pin is still baking
    void pinUrl(code, floating).then((url) => {
      img.src = url;
      img.style.visibility = '';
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
  // A single masked sheen, clipped to this flag's own silhouette. Only the flag in
  // hand moves; every planted flag stays a static cached sprite.
  const wave = document.createElement('div');
  wave.className = 'flag-wave';
  wave.setAttribute('aria-hidden', 'true');
  current.append(wave);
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

  const api = {
    setCurrent(code: string | null, name?: string) {
      if (code === null) {
        current.style.display = 'none';
        currentImg?.remove();
        currentImg = null;
        nameEl.textContent = '';
        return;
      }
      // a fresh <img> per flag: no stale raster of the previous flag can linger
      currentImg?.remove();
      wave.style.opacity = '0'; // no stale mask while the next flag bakes
      const img = mount(code, name ?? '', true);
      currentImg = img;
      current.insertBefore(img, wave);
      void pinUrl(code, true).then((url) => {
        if (currentImg !== img) return; // the player already moved on
        const mask = `url("${url}")`;
        wave.style.setProperty('-webkit-mask-image', mask);
        wave.style.setProperty('mask-image', mask);
        wave.style.opacity = '';
      });
      current.style.display = '';
      nameEl.textContent = name ?? '';
    },
    plant(code: string, at: LonLat, wobble = false) {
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
    async ready(codes: string[]) {
      await Promise.all(codes.flatMap((c) => [pinUrl(c, true), pinUrl(c)]));
    },
    preload(codes: string[]) {
      for (const code of codes) {
        void pinUrl(code, true);
        void pinUrl(code);
      }
    },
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
      // Planted picks stick straight out of the surface: every normal passes through the
      // globe centre (the screen centre), so a pick leans away from it and foreshortens
      // by the sine of its angle to the view ray. The floor keeps a head-on pick visible.
      const view = globe.getView();
      const centre = globe.project([view.lon, view.lat]);
      const cam = lonLatToVec([view.lon, view.lat]).map((c) => c * (1 + view.zoom));
      for (const pt of pts) {
        pt.p.el.style.display = pt.visible ? '' : 'none';
        if (!pt.visible) continue;
        const n = lonLatToVec(pt.p.at);
        const ray = n.map((c, i) => c - cam[i]);
        const len = Math.hypot(...ray);
        const cos = Math.abs(n[0] * ray[0] + n[1] * ray[1] + n[2] * ray[2]) / len;
        const tilt = Math.sqrt(Math.max(0, 1 - cos * cos));
        const reach = Math.max(0.5, tilt);
        // Blend from upright (facing us, near the centre) to radial (at the limb): the
        // pure radial angle flips around a pick passing the centre and spins it.
        const dx = pt.x - centre.x;
        const dy = pt.y - centre.y;
        const d = Math.hypot(dx, dy) || 1;
        const lean = Math.atan2((dx / d) * tilt, 1 - tilt - (dy / d) * tilt);
        // translate so the tip pixel (3, 120) lands on the projected point; rotate and
        // shorten about that tip (the CSS transform-origin)
        pt.p.el.style.transform = `translate(${pt.x - TIP_X}px, ${pt.y - PIN_H}px) rotate(${lean}rad) scale(var(--pin-scale, 1), calc(var(--pin-scale, 1) * ${reach}))`;
      }
    },
  };
  // Test/dev hook, absent from production: lets a screenshot script plant a dense
  // cluster without touching the app's own surface.
  if (import.meta.env.DEV || import.meta.env.MODE === 'test') {
    (layer as unknown as Record<string, unknown>).__pins = api;
  }
  return api;
}
