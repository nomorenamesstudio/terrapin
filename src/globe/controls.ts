// Turntable controls: drag aims, wheel/pinch zoom, tap/Space/Enter commit.
// The globe never rolls, so north stays up and the camera always looks straight
// down at [lon, lat]. Pure DOM + math: no three.js, so tests run anywhere.
import type { View } from '../types';

export const FOV_DEG = 60;
// Closest approach: Vatican City (about 0.000165 rad wide) spans >= 40 px of a
// 390 px wide phone screen at height 0.0025 above the surface (fov 60, portrait).
export const MIN_ZOOM = 0.0025;
export const MAX_ZOOM = 3;
export const START_VIEW: View = { lon: 15, lat: 52, zoom: 1.5 };

const clampLat = (lat: number): number => Math.max(-89, Math.min(89, lat));
const clampZoom = (z: number): number => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
const wrapLon = (lon: number): number => ((((lon + 180) % 360) + 360) % 360) - 180;

// Radians of surface arc per screen pixel at the current zoom; the point under the
// finger then follows the finger at every zoom level.
const radPerPx = (el: HTMLElement): number =>
  (2 * Math.tan(((FOV_DEG / 2) * Math.PI) / 180)) / Math.max(1, el.clientHeight);

type Pointer = { x: number; y: number };

export function attachControls(
  el: HTMLElement,
  get: () => View,
  set: (v: View) => void,
  onCommit: () => void,
): () => void {
  const pointers = new Map<number, Pointer>();
  let maxPointers = 0; // a gesture that was ever multi-touch never commits
  let startX = 0;
  let startY = 0;
  let startT = 0;
  let pinchDist = 0;

  const onDown = (e: PointerEvent): void => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    maxPointers = Math.max(maxPointers, pointers.size);
    if (pointers.size === 1) {
      startX = e.clientX;
      startY = e.clientY;
      startT = performance.now();
      el.focus({ preventScroll: true });
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };

  const onMove = (e: PointerEvent): void => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const px = p.x;
    const py = p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.size === 1) {
      const v = get();
      const degPerPx = radPerPx(el) * v.zoom * (180 / Math.PI);
      set({
        ...v,
        lon: wrapLon(v.lon - (e.clientX - px) * degPerPx),
        lat: clampLat(v.lat + (e.clientY - py) * degPerPx),
      });
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist > 0 && d > 0) {
        const v = get();
        set({ ...v, zoom: clampZoom((v.zoom * pinchDist) / d) });
      }
      pinchDist = d;
    }
  };

  const onUp = (e: PointerEvent): void => {
    pointers.delete(e.pointerId);
    if (pointers.size === 1) pinchDist = 0; // remaining finger drags, its tap can still not commit
    if (pointers.size === 0) {
      const moved = Math.hypot(e.clientX - startX, e.clientY - startY);
      if (maxPointers === 1 && moved < 8 && performance.now() - startT < 300) onCommit();
      maxPointers = 0;
    }
  };

  const onCancel = (e: PointerEvent): void => {
    pointers.delete(e.pointerId);
    if (pointers.size === 0) maxPointers = 0;
  };

  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const v = get();
    set({ ...v, zoom: clampZoom(v.zoom * Math.exp(e.deltaY * 0.001)) });
  };

  const onKey = (e: KeyboardEvent): void => {
    switch (e.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown':
      case '+':
      case '=':
      case '-':
      case '_':
      case ' ':
      case 'Enter':
        break;
      default:
        return;
    }
    e.preventDefault();
    const v = get();
    const step = v.zoom * 2; // degrees of surface arc per key press, scales with zoom
    switch (e.key) {
      case 'ArrowLeft':
        set({ ...v, lon: wrapLon(v.lon - step) });
        break;
      case 'ArrowRight':
        set({ ...v, lon: wrapLon(v.lon + step) });
        break;
      case 'ArrowUp':
        set({ ...v, lat: clampLat(v.lat + step) });
        break;
      case 'ArrowDown':
        set({ ...v, lat: clampLat(v.lat - step) });
        break;
      case '+':
      case '=':
        set({ ...v, zoom: clampZoom(v.zoom / 1.2) });
        break;
      case '-':
      case '_':
        set({ ...v, zoom: clampZoom(v.zoom * 1.2) });
        break;
      case ' ':
      case 'Enter':
        onCommit();
        break;
    }
  };

  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onCancel);
  el.addEventListener('wheel', onWheel, { passive: false });
  el.addEventListener('keydown', onKey);
  return () => {
    el.removeEventListener('pointerdown', onDown);
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerup', onUp);
    el.removeEventListener('pointercancel', onCancel);
    el.removeEventListener('wheel', onWheel);
    el.removeEventListener('keydown', onKey);
  };
}
