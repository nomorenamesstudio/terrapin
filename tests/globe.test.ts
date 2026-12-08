import { readFileSync } from 'node:fs';
import { geoArea } from 'd3-geo';
import { describe, expect, it } from 'vitest';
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
  function harness(get: () => View = () => base) {
    const el = fakeEl();
    const sets: View[] = [];
    let commits = 0;
    attachControls(el as unknown as HTMLElement, get, (v) => sets.push({ ...v }), () => {
      commits++;
    });
    const down = (id: number, x: number, y: number) =>
      el.dispatch('pointerdown', { pointerId: id, clientX: x, clientY: y });
    const move = (id: number, x: number, y: number) =>
      el.dispatch('pointermove', { pointerId: id, clientX: x, clientY: y });
    const up = (id: number, x: number, y: number) =>
      el.dispatch('pointerup', { pointerId: id, clientX: x, clientY: y });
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
});
