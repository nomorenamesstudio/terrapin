// Toothpick pins: the current flag rides above the centre dot, and a correct commit
// plants a pin at the landing spot. They are DOM overlays re-projected after every
// render, so they never fight the WebGL scene for depth.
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

  const makePin = (code: string | null): { el: HTMLElement; img: HTMLImageElement; body: HTMLElement } => {
    const el = document.createElement('div');
    el.className = 'pin';
    const body = document.createElement('div');
    body.className = 'body';
    const stick = document.createElement('div');
    stick.className = 'stick';
    const img = document.createElement('img');
    img.alt = '';
    if (code) img.src = `flags/${code.toLowerCase()}.svg`;
    body.append(stick, img);
    el.append(body);
    return { el, img, body };
  };

  const current = makePin(null);
  current.el.id = 'current-pin';
  layer.append(current.el);
  const nameEl = document.createElement('div');
  nameEl.id = 'flag-name';
  layer.append(nameEl);

  const planted: { at: LonLat; el: HTMLElement }[] = [];

  const clearAll = (): void => {
    for (const p of planted) p.el.remove();
    planted.length = 0;
    current.el.style.display = 'none';
    nameEl.textContent = '';
  };
  globe.onReset(clearAll);

  return {
    setCurrent(code, name) {
      if (code === null) {
        current.el.style.display = 'none';
        nameEl.textContent = '';
        return;
      }
      current.img.src = `flags/${code.toLowerCase()}.svg`;
      current.el.style.display = '';
      nameEl.textContent = name ?? '';
    },
    plant(code, at) {
      const { el } = makePin(code);
      layer.append(el);
      planted.push({ at, el });
    },
    bounce() {
      if (reducedMotion()) return; // no motion under prefers-reduced-motion
      current.body.classList.remove('bounce');
      void current.body.offsetWidth; // restart the CSS animation
      current.body.classList.add('bounce');
    },
    clear: clearAll,
    update() {
      const h = flagPx(globe.getView().zoom);
      layer.style.setProperty('--pin-scale', String(h / 21));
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
