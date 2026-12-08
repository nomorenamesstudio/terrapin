// Toothpick pins: the current flag rides above the centre dot with a tip pointing at
// it, and a correct commit plants a flag whose stick ends exactly at the landing spot.
// They are DOM overlays re-projected after every render, so they never fight the WebGL
// scene for depth.
//
// The flag in hand is always above planted flags, every flag keeps its own aspect
// ratio (no letterboxing, so no pixel of another flag can linger beside a square one),
// and each flag change mounts a fresh <img>: on iOS Safari, reusing one <img> and
// swapping src leaves the old raster showing in the letterbox area around SVGs.
import type { LonLat, View } from '../types';

type PinGlobe = {
  getView(): View;
  project(p: LonLat): { x: number; y: number; visible: boolean };
  onReset(cb: () => void): void;
};

const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// Flag height in CSS px at a given zoom: readable up close, small when surveying.
const flagPx = (zoom: number): number => Math.max(10, Math.min(64, 2.8 / zoom));
const BASE_FLAG_H = 21;

// A fresh <img> whose box takes the flag's own proportions once loaded.
const flagImage = (code: string, alt: string): HTMLImageElement => {
  const img = document.createElement('img');
  img.alt = alt;
  img.src = `flags/${code.toLowerCase()}.svg`;
  img.addEventListener('load', () => {
    const ratio = (img.naturalWidth || 4) / (img.naturalHeight || 3);
    img.style.width = `${Math.round(BASE_FLAG_H * ratio)}px`;
  });
  return img;
};

export function createPins(globe: PinGlobe): {
  setCurrent(code: string | null, name?: string): void;
  plant(code: string, at: LonLat): void;
  bounce(): void;
  clear(): void;
  update(): void;
} {
  const root = document.querySelector<HTMLElement>('#app')!;
  const layer = document.createElement('div');
  layer.id = 'pins';
  root.append(layer);

  // Planted pins: the box is the stick column; the flag hangs to its right. The flag in
  // hand is the same toothpick, only bigger, and it shows the point it will land on.
  const makePin = (code: string | null, withTip: boolean): HTMLElement => {
    const el = document.createElement('div');
    el.className = 'pin';
    const body = document.createElement('div');
    body.className = 'body';
    const stick = document.createElement('div');
    stick.className = 'stick';
    body.append(stick);
    if (withTip) {
      const tip = document.createElement('div');
      tip.className = 'tip';
      body.append(tip);
    }
    if (code) body.append(flagImage(code, ''));
    el.append(body);
    return el;
  };

  const current = makePin('', true);
  current.id = 'current-pin';
  const currentBody = current.querySelector<HTMLElement>('.body')!;
  let currentImg: HTMLImageElement | null = null;
  const nameEl = document.createElement('div');
  nameEl.id = 'flag-name';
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
      currentImg?.remove(); // a fresh element: no stale raster of the previous flag
      currentImg = flagImage(code, name ?? '');
      const tip = current.querySelector('.tip')!;
      currentBody.insertBefore(currentImg, tip); // flag above the tip, stick on the left
      current.style.display = '';
      nameEl.textContent = name ?? '';
    },
    plant(code, at) {
      const el = makePin(code, false);
      layer.append(el);
      planted.push({ at, el });
    },
    bounce() {
      if (reducedMotion()) return; // no motion under prefers-reduced-motion
      currentBody.classList.remove('bounce');
      void currentBody.offsetWidth; // restart the CSS animation
      currentBody.classList.add('bounce');
    },
    clear: clearAll,
    update() {
      const h = flagPx(globe.getView().zoom);
      layer.style.setProperty('--pin-scale', String(h / BASE_FLAG_H));
      const pts = planted.map((p) => {
        const { x, y, visible } = globe.project(p.at);
        return { p, x, y, visible };
      });
      // Splay: push pairs that crowd each other apart along their own axis.
      const sep = h * 1.2;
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
        pt.p.el.style.transform = `translate(${pt.x}px, ${pt.y}px) scale(var(--pin-scale, 1))`;
      }
    },
  };
}
