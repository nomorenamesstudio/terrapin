import { readFileSync } from 'node:fs';
import { geoArea } from 'd3-geo';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { attachControls } from '../src/globe/controls';
import { buildCountryMesh, lonLatToVec, vecToLonLat } from '../src/globe/mesh';
import type { View, WorldData } from '../src/types';

const world: WorldData = JSON.parse(
  readFileSync(new URL('../public/data/europe.json', import.meta.url), 'utf8'),
);

type Mesh = ReturnType<typeof buildCountryMesh>;
let all: { code: string; mesh: Mesh }[] | null = null;
const meshes = () =>
  (all ??= world.countries.map((c) => ({ code: c.code, mesh: buildCountryMesh(c) })));

const RAD_TO_DEG = 180 / Math.PI;

describe('buildCountryMesh', () => {
  it('round-trips lon/lat through unit vectors', () => {
    for (const [lon, lat] of [
      [0, 0],
      [12.4534, 41.9029],
      [-175, 66],
      [179.9, -45],
      [-30, 45],
    ] as const) {
      const v = lonLatToVec([lon, lat]);
      expect(Math.hypot(v[0], v[1], v[2])).toBeCloseTo(1, 12);
      const back = vecToLonLat(v);
      expect(back[0]).toBeCloseTo(lon, 7);
      expect(back[1]).toBeCloseTo(lat, 7);
    }
  });

  it('faces every triangle outward with no edge over 2.5 degrees', () => {
    let triangles = 0;
    let maxEdgeDeg = 0;
    // Orientation is only decidable from stored Float32 positions when the triple
    // product is above the f32 noise floor (~1e-6); smaller slivers (Vatican's own
    // triangles sit near 5e-9) are oriented at build time in f64 and cannot be
    // re-measured from storage, so they are excluded from the aggregate.
    let minOutward = Infinity;
    let decidable = 0;
    let degenerate = false;
    for (const { mesh } of meshes()) {
      const { positions, indices } = mesh;
      expect(indices.length % 3).toBe(0);
      for (let t = 0; t < indices.length; t += 3) {
        const i = indices[t];
        const j = indices[t + 1];
        const k = indices[t + 2];
        if (i === j || j === k || k === i) {
          degenerate = true;
          continue;
        }
        const ax = positions[i * 3];
        const ay = positions[i * 3 + 1];
        const az = positions[i * 3 + 2];
        const bx = positions[j * 3];
        const by = positions[j * 3 + 1];
        const bz = positions[j * 3 + 2];
        const cx = positions[k * 3];
        const cy = positions[k * 3 + 1];
        const cz = positions[k * 3 + 2];
        const d =
          ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
        if (Math.abs(d) > 1e-6) {
          minOutward = Math.min(minOutward, d);
          decidable++;
        }
        const edge = (dot: number) => Math.acos(Math.min(1, Math.max(-1, dot))) * RAD_TO_DEG;
        maxEdgeDeg = Math.max(
          maxEdgeDeg,
          edge(ax * bx + ay * by + az * bz),
          edge(bx * cx + by * cy + bz * cz),
          edge(cx * ax + cy * ay + cz * az),
        );
        triangles++;
      }
    }
    console.log(
      `triangles across all ${meshes().length} countries: ${triangles} (${decidable} orientation-decidable)`,
    );
    expect(triangles).toBeGreaterThan(0);
    expect(degenerate).toBe(false);
    expect(decidable).toBeGreaterThan(0);
    expect(minOutward).toBeGreaterThan(0);
    expect(maxEdgeDeg).toBeLessThanOrEqual(2.5);
  });

  it('covers FR, IT and RU within 1% of their spherical area', () => {
    for (const code of ['FR', 'IT', 'RU']) {
      const country = world.countries.find((c) => c.code === code)!;
      const { positions, indices } = buildCountryMesh(country);
      let meshArea = 0;
      for (let t = 0; t < indices.length; t += 3) {
        const a = [positions[indices[t] * 3], positions[indices[t] * 3 + 1], positions[indices[t] * 3 + 2]];
        const b = [positions[indices[t + 1] * 3], positions[indices[t + 1] * 3 + 1], positions[indices[t + 1] * 3 + 2]];
        const c = [positions[indices[t + 2] * 3], positions[indices[t + 2] * 3 + 1], positions[indices[t + 2] * 3 + 2]];
        const dotAB = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        const dotBC = b[0] * c[0] + b[1] * c[1] + b[2] * c[2];
        const dotCA = c[0] * a[0] + c[1] * a[1] + c[2] * a[2];
        const det =
          a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
        meshArea += 2 * Math.atan2(Math.abs(det), 1 + dotAB + dotBC + dotCA);
      }
      const truth = geoArea({ type: 'MultiPolygon', coordinates: country.polygons });
      expect(Math.abs(meshArea - truth) / truth).toBeLessThan(0.01);
    }
  });
});

// ---- controls ----

type Ev = Record<string, unknown> & { preventDefault: () => void };
function fakeEl() {
  const listeners = new Map<string, Set<(e: Ev) => void>>();
  return {
    focus: () => {},
    clientHeight: 800, // radPerPx reads the viewport height
    addEventListener: (t: string, f: (e: Ev) => void) => {
      if (!listeners.has(t)) listeners.set(t, new Set());
      listeners.get(t)!.add(f);
    },
    removeEventListener: (t: string, f: (e: Ev) => void) => {
      listeners.get(t)?.delete(f);
    },
    dispatch: (t: string, e: Partial<Ev>) => {
      const full = { preventDefault: () => {}, ...e } as Ev;
      for (const f of [...(listeners.get(t) ?? [])]) f(full);
    },
  };
}

describe('attachControls', () => {
  const base: View = { lon: 15, lat: 52, zoom: 1.5 };
  type Frame = (t: number) => void;
  let pending: Map<number, Frame>;
  let nextHandle: number;

  beforeEach(() => {
    pending = new Map();
    nextHandle = 0;
    (globalThis as Record<string, unknown>).requestAnimationFrame = (cb: Frame) => {
      pending.set(++nextHandle, cb);
      return nextHandle;
    };
    (globalThis as Record<string, unknown>).cancelAnimationFrame = (handle: number) => {
      pending.delete(handle);
    };
  });
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).requestAnimationFrame;
    delete (globalThis as Record<string, unknown>).cancelAnimationFrame;
    delete (globalThis as Record<string, unknown>).matchMedia;
  });

  // Runs one animation frame at time t; glides reschedule themselves inside.
  const pump = (t: number): void => {
    const callbacks = [...pending.values()];
    pending.clear();
    for (const cb of callbacks) cb(t);
  };

  function harness(get: () => View = () => base) {
    const el = fakeEl();
    const sets: View[] = [];
    let commits = 0;
    attachControls(el as unknown as HTMLElement, get, (v) => sets.push({ ...v }), () => {
      commits++;
    });
    const down = (id: number, x: number, y: number, t?: number) =>
      el.dispatch('pointerdown', { pointerId: id, clientX: x, clientY: y, ...(t !== undefined && { timeStamp: t }) });
    const move = (id: number, x: number, y: number, t?: number) =>
      el.dispatch('pointermove', { pointerId: id, clientX: x, clientY: y, ...(t !== undefined && { timeStamp: t }) });
    const up = (id: number, x: number, y: number, t?: number) =>
      el.dispatch('pointerup', { pointerId: id, clientX: x, clientY: y, ...(t !== undefined && { timeStamp: t }) });
    return { el, sets, commits: () => commits, down, move, up };
  }

  it('commits once on a tap (<8 px, <300 ms)', () => {
    const h = harness();
    h.down(1, 100, 100);
    h.move(1, 103, 102); // 3.6 px, immediate
    h.up(1, 103, 102);
    expect(h.commits()).toBe(1);
  });

  it('does not commit on a drag, and a right drag goes west', () => {
    const h = harness();
    h.down(1, 100, 100);
    h.move(1, 140, 105);
    h.up(1, 140, 105);
    expect(h.commits()).toBe(0);
    expect(h.sets.length).toBeGreaterThan(0);
    expect(h.sets[h.sets.length - 1].lon).toBeLessThan(base.lon);
  });

  it('does not commit when a pinch lifts both fingers', () => {
    const h = harness();
    h.down(1, 100, 100);
    h.down(2, 150, 100);
    h.move(1, 120, 100);
    h.up(1, 120, 100); // one finger still down
    h.up(2, 150, 100);
    expect(h.commits()).toBe(0);
  });

  it('pinch spreads to zoom in', () => {
    const h = harness();
    h.down(1, 100, 100);
    h.down(2, 150, 100);
    h.move(1, 90, 100); // 50 px -> 60 px apart
    h.move(2, 160, 100);
    h.up(1, 90, 100);
    h.up(2, 160, 100);
    expect(h.sets.some((v) => v.zoom < base.zoom)).toBe(true);
  });

  it('clamps latitude at ±89 while dragging', () => {
    let view: View = { lon: 0, lat: 88.5, zoom: 1 };
    const h = harness(() => view);
    h.down(1, 200, 200);
    h.move(1, 200, 400); // drag down: north
    h.up(1, 200, 400);
    expect(Math.max(...h.sets.map((v) => v.lat))).toBe(89);
    view = { lon: 0, lat: -88.5, zoom: 1 };
    h.down(2, 200, 200);
    h.move(2, 200, 0); // drag up: south
    h.up(2, 200, 0);
    expect(Math.min(...h.sets.map((v) => v.lat))).toBe(-89);
  });

  it('answers keyboard: arrows steer, +/- and wheel zoom, Space/Enter commit', () => {
    const h = harness();
    h.el.dispatch('keydown', { key: 'ArrowLeft' });
    expect(h.sets.pop()?.lon).toBeLessThan(base.lon);
    h.el.dispatch('keydown', { key: 'ArrowRight' });
    expect(h.sets.pop()?.lon).toBeGreaterThan(base.lon);
    h.el.dispatch('keydown', { key: 'ArrowUp' });
    expect(h.sets.pop()?.lat).toBeGreaterThan(base.lat);
    h.el.dispatch('keydown', { key: '+' });
    expect(h.sets.pop()?.zoom).toBeLessThan(base.zoom);
    h.el.dispatch('keydown', { key: '-' });
    expect(h.sets.pop()?.zoom).toBeGreaterThan(base.zoom);
    h.el.dispatch('wheel', { deltaY: -120 });
    expect(h.sets.pop()?.zoom).toBeLessThan(base.zoom);
    h.el.dispatch('keydown', { key: 'Enter' });
    h.el.dispatch('keydown', { key: ' ' });
    expect(h.commits()).toBe(2);
  });

  // A tracked harness for glide tests: set() writes back into the view get() returns.
  function glideHarness() {
    let view: View = { ...base };
    const el = fakeEl();
    const sets: View[] = [];
    let commits = 0;
    attachControls(
      el as unknown as HTMLElement,
      () => view,
      (v) => {
        view = { ...v };
        sets.push({ ...v });
      },
      () => {
        commits++;
      },
    );
    const down = (id: number, x: number, y: number, t?: number) =>
      el.dispatch('pointerdown', { pointerId: id, clientX: x, clientY: y, ...(t !== undefined && { timeStamp: t }) });
    const move = (id: number, x: number, y: number, t?: number) =>
      el.dispatch('pointermove', { pointerId: id, clientX: x, clientY: y, ...(t !== undefined && { timeStamp: t }) });
    const up = (id: number, x: number, y: number, t?: number) =>
      el.dispatch('pointerup', { pointerId: id, clientX: x, clientY: y, ...(t !== undefined && { timeStamp: t }) });
    // five 40 px moves 16 ms apart, released right after the last move (t0 + 80)
    const flick = (t0 = 0): number => {
      let t = t0;
      down(1, 100, 100, t);
      for (let i = 1; i <= 5; i++) {
        t += 16;
        move(1, 100 + i * 40, 100, t);
      }
      up(1, 300, 100, t);
      return t;
    };
    return {
      set: (v: View) => {
        view = v;
      }, el, sets, view: () => view, commits: () => commits, down, move, up, flick };
  }

  it('glides after a released drag, decays to a stop, frame-rate independently', () => {
    const a = glideHarness();
    const release = a.flick();
    const lonAtRelease = a.view().lon;
    const setsAtRelease = a.sets.length;
    for (let t = release + 16; t <= release + 4000; t += 16) pump(t);
    expect(Math.abs(a.view().lon - lonAtRelease)).toBeGreaterThan(10); // it really glided
    expect(a.sets.length).toBeGreaterThan(setsAtRelease);
    const setsA = a.sets.length;
    pump(release + 4400);
    expect(a.sets.length).toBe(setsA); // and came to a stop

    // the same drag, but a few huge frames instead of ~250 small ones: same total
    const b = glideHarness();
    const releaseB = b.flick();
    for (const t of [releaseB + 2400, releaseB + 4800, releaseB + 7200]) pump(t);
    expect(Math.abs(b.view().lon - a.view().lon)).toBeLessThan(1e-6);
  });

  it('a flick across the antimeridian glides the short way', () => {
    const h = glideHarness();
    h.flick();
    const travel = base.lon - h.view().lon; // degrees one flick drags westward
    h.down(9, 0, 0, 500); // stop that glide
    h.up(9, 0, 0, 500);
    // start so that 180 is crossed in the middle of the next drag
    h.set({ ...base, lon: -180 + travel / 2 });
    const end = h.flick(1000);
    const atRelease = h.view().lon;
    expect(atRelease).toBeGreaterThan(0); // it really crossed
    pump(end + 16);
    const step = ((h.view().lon - atRelease + 540) % 360) - 180;
    expect(step).toBeLessThan(0); // still westward
    expect(step).toBeGreaterThan(-20);
  });

  it('a tap during a glide only stops it, and does not commit', () => {
    const h = glideHarness();
    h.flick();
    pump(96);
    const setsSoFar = h.sets.length;
    expect(setsSoFar).toBeGreaterThan(0);
    h.down(2, 300, 300);
    h.up(2, 300, 300);
    expect(h.commits()).toBe(0);
    pump(112);
    pump(128);
    expect(h.sets.length).toBe(setsSoFar);
  });

  it('touching, a wheel tick, a pinch and an arrow key each stop a glide', () => {
    for (const kind of ['touch', 'wheel', 'pinch', 'arrow'] as const) {
      const h = glideHarness();
      h.flick();
      const before = h.sets.length;
      pump(96);
      expect(h.sets.length).toBeGreaterThan(before); // the glide is running
      if (kind === 'touch') h.down(2, 200, 200);
      if (kind === 'wheel') h.el.dispatch('wheel', { deltaY: 120 });
      if (kind === 'pinch') {
        h.down(2, 200, 200);
        h.down(3, 260, 200);
      }
      if (kind === 'arrow') h.el.dispatch('keydown', { key: 'ArrowLeft' });
      const after = h.sets.length;
      pump(112);
      pump(128);
      expect(h.sets.length).toBe(after);
      expect(h.commits()).toBe(0);
    }
  });

  it('Space during a glide stops it and commits what is under the dot', () => {
    const h = glideHarness();
    h.flick();
    const before = h.sets.length;
    pump(96);
    expect(h.sets.length).toBeGreaterThan(before); // the glide is running
    h.el.dispatch('keydown', { key: ' ' });
    expect(h.commits()).toBe(1);
    const after = h.sets.length;
    pump(112);
    pump(128);
    expect(h.sets.length).toBe(after);
  });

  it('a finger that rested before lifting gives no glide', () => {
    const fast = glideHarness();
    fast.flick();
    const fastBefore = fast.sets.length;
    pump(96);
    expect(fast.sets.length).toBeGreaterThan(fastBefore); // the same flick, no rest, glides

    const h = glideHarness();
    let t = 0;
    h.down(1, 100, 100, t);
    for (let i = 1; i <= 5; i++) {
      t += 16;
      h.move(1, 100 + i * 40, 100, t);
    }
    const before = h.sets.length;
    t += 400; // the finger rests on the glass
    h.up(1, 300, 100, t);
    pump(t + 16);
    pump(t + 32);
    expect(h.sets.length).toBe(before);
  });

  it('never glides under prefers-reduced-motion', () => {
    const normal = glideHarness();
    normal.flick();
    const nBefore = normal.sets.length;
    pump(96);
    expect(normal.sets.length).toBeGreaterThan(nBefore); // without the flag it glides

    (globalThis as Record<string, unknown>).matchMedia = () => ({ matches: true });
    const h = glideHarness();
    h.flick();
    const before = h.sets.length;
    pump(96);
    pump(112);
    expect(h.sets.length).toBe(before);
  });
});
