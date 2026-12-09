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

// Glide: releasing a drag keeps the globe turning with an exponential decay. Each
// frame moves the analytic integral v*tau*(1 - e^(-dt/tau)) of the decaying velocity,
// and the whole glide draws from one distance budget |v0|*tau, so it covers exactly
// the same total whatever the frame rate, and stops when the budget runs out.
const GLIDE_TAU_MS = 300;
const GLIDE_START_DEG_PER_MS = 0.002; // a slower release is a stop, not a glide
const GLIDE_TAIL_DEG = 0.002; // flush the last ~200 m of arc so the glide ends in finite time
const GLIDE_WINDOW_MS = 100; // release velocity is measured over the last 100 ms

const clampLat = (lat: number): number => Math.max(-89, Math.min(89, lat));
const clampZoom = (z: number): number => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
const wrapLon = (lon: number): number => ((((lon + 180) % 360) + 360) % 360) - 180;
const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// Radians of surface arc per screen pixel at the current zoom; the point under the
// finger then follows the finger at every zoom level.
const radPerPx = (el: HTMLElement): number =>
  (2 * Math.tan(((FOV_DEG / 2) * Math.PI) / 180)) / Math.max(1, el.clientHeight);

type Pointer = { x: number; y: number };
type MoveSample = { t: number; lon: number; lat: number };

export function attachControls(
  el: HTMLElement,
  get: () => View,
  set: (v: View) => void,
  onCommit: () => void,
): { detach(): void; stopGlide(): void } {
  const pointers = new Map<number, Pointer>();
  let maxPointers = 0; // a gesture that was ever multi-touch never commits
  let stoppedGlideOnDown = false; // the tap that stopped a glide must not commit
  let startX = 0;
  let startY = 0;
  let startT = 0;
  let pinchDist = 0;
  const lastMoves: MoveSample[] = []; // recent single-pointer drag samples

  let glide = 0; // rAF handle; 0 means no glide
  let glideVLon = 0;
  let glideVLat = 0;
  let glideLastT = 0;
  let glideBudget = 0; // degrees of arc still to travel

  const glideStep = (t: number): void => {
    glide = 0;
    const decay = Math.exp((-Math.max(1, t - glideLastT)) / GLIDE_TAU_MS);
    let dLon = glideVLon * GLIDE_TAU_MS * (1 - decay);
    let dLat = glideVLat * GLIDE_TAU_MS * (1 - decay);
    const dist = Math.hypot(dLon, dLat);
    if (dist > glideBudget || glideBudget <= GLIDE_TAIL_DEG) {
      // spend exactly what is left, along this frame's direction, and stop
      const f = glideBudget / (dist || 1);
      dLon *= f;
      dLat *= f;
      glideBudget = 0;
    } else glideBudget -= dist;
    glideVLon *= decay;
    glideVLat *= decay;
    const v = get();
    set({
      ...v,
      lon: wrapLon(v.lon + dLon),
      lat: clampLat(v.lat + dLat),
    });
    if (glideBudget <= 1e-9) return;
    glideLastT = t;
    glide = requestAnimationFrame(glideStep);
  };

  const stopGlide = (): void => {
    if (glide !== 0) {
      cancelAnimationFrame(glide);
      glide = 0;
    }
  };

  const startGlide = (vLon: number, vLat: number, releaseT: number): void => {
    if (glide !== 0 || reducedMotion()) return;
    if (Math.hypot(vLon, vLat) < GLIDE_START_DEG_PER_MS) return;
    glideVLon = vLon;
    glideVLat = vLat;
    glideLastT = releaseT;
    glideBudget = Math.hypot(vLon, vLat) * GLIDE_TAU_MS;
    glide = requestAnimationFrame(glideStep);
  };

  const onDown = (e: PointerEvent): void => {
    if (glide !== 0) {
      stopGlide();
      stoppedGlideOnDown = true; // a tap during a glide only stops it
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    maxPointers = Math.max(maxPointers, pointers.size);
    if (pointers.size === 1) {
      lastMoves.length = 0;
      startX = e.clientX;
      startY = e.clientY;
      startT = e.timeStamp || performance.now();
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
      const next = {
        ...v,
        lon: wrapLon(v.lon - (e.clientX - px) * degPerPx),
        lat: clampLat(v.lat + (e.clientY - py) * degPerPx),
      };
      set(next);
      lastMoves.push({ t: e.timeStamp || performance.now(), lon: next.lon, lat: next.lat });
      if (lastMoves.length > 16) lastMoves.shift();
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
      const now = e.timeStamp || performance.now();
      const moved = Math.hypot(e.clientX - startX, e.clientY - startY);
      if (maxPointers === 1 && !stoppedGlideOnDown && moved < 8 && now - startT < 300) {
        onCommit();
      } else if (maxPointers === 1 && moved >= 8) {
        // release velocity over the last 100 ms of the drag; a rested finger has
        // no sample in the window and gives no glide
        const old = lastMoves.find((m) => m.t >= now - GLIDE_WINDOW_MS);
        if (old) {
          const v = get();
          const dt = now - old.t;
          if (dt > 0)
            startGlide(wrapLon(v.lon - old.lon) / dt, (v.lat - old.lat) / dt, now);
        }
      }
      maxPointers = 0;
      stoppedGlideOnDown = false;
      lastMoves.length = 0;
    }
  };

  const onCancel = (e: PointerEvent): void => {
    stopGlide();
    pointers.delete(e.pointerId);
    if (pointers.size === 0) {
      maxPointers = 0;
      stoppedGlideOnDown = false;
      lastMoves.length = 0;
    }
  };

  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    stopGlide();
    const v = get();
    set({ ...v, zoom: clampZoom(v.zoom * Math.exp(e.deltaY * 0.001)) });
  };

  const onKey = (e: KeyboardEvent): void => {
    // Space/Enter aimed at a focused button belong to that button, never to the globe
    if ((e.target as HTMLElement | null)?.closest?.('button')) return;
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
        stopGlide();
        set({ ...v, lon: wrapLon(v.lon - step) });
        break;
      case 'ArrowRight':
        stopGlide();
        set({ ...v, lon: wrapLon(v.lon + step) });
        break;
      case 'ArrowUp':
        stopGlide();
        set({ ...v, lat: clampLat(v.lat + step) });
        break;
      case 'ArrowDown':
        stopGlide();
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
        // committing during a glide first stops it, then commits what is under the dot
        stopGlide();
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
  return {
    detach(): void {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('keydown', onKey);
    },
    stopGlide,
  };
}
