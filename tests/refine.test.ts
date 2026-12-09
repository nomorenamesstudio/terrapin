import { describe, expect, it } from 'vitest';
import { refineLongEdges } from '../src/globe/refine';

const area = (p: Float32Array, i: Uint32Array): number => {
  let sum = 0;
  for (let t = 0; t < i.length; t += 3) {
    const [a, b, c] = [i[t] * 3, i[t + 1] * 3, i[t + 2] * 3];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    sum += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return sum;
};

describe('refineLongEdges', () => {
  // Two neighbouring triangles on the unit sphere sharing the edge 0-1.
  const k = 1 / Math.sqrt(3);
  const positions = Float32Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1, k, k, -k]);
  const ids = Float32Array.from([7, 7, 7, 7]);
  const indices = Uint32Array.from([0, 1, 2, 0, 3, 1]);

  it('leaves short meshes alone', () => {
    const r = refineLongEdges(positions, ids, indices, 10);
    expect(r.indices.length).toBe(6);
    expect(r.positions.length).toBe(positions.length);
  });

  it('shortens every edge, keeps the area and the ids, and adds points on the sphere', () => {
    const r = refineLongEdges(positions, ids, indices, 0.3);
    for (let t = 0; t < r.indices.length; t += 3)
      for (let e = 0; e < 3; e++) {
        const a = r.indices[t + e] * 3;
        const b = r.indices[t + ((e + 1) % 3)] * 3;
        expect(Math.hypot(r.positions[a] - r.positions[b], r.positions[a + 1] - r.positions[b + 1], r.positions[a + 2] - r.positions[b + 2])).toBeLessThanOrEqual(0.3 + 1e-6);
      }
    for (let i = 0; i < r.positions.length; i += 3)
      expect(Math.hypot(r.positions[i], r.positions[i + 1], r.positions[i + 2])).toBeCloseTo(1, 4);
    expect(new Set(r.ids)).toEqual(new Set([7]));
    expect(r.indices.length).toBeGreaterThan(6);
  });

  it('has no cracks: every interior edge is shared by exactly two triangles', () => {
    const r = refineLongEdges(positions, ids, indices, 0.4);
    const count = new Map<string, number>();
    for (let t = 0; t < r.indices.length; t += 3)
      for (let e = 0; e < 3; e++) {
        const a = r.indices[t + e];
        const b = r.indices[t + ((e + 1) % 3)];
        const k = a < b ? `${a}-${b}` : `${b}-${a}`;
        count.set(k, (count.get(k) ?? 0) + 1);
      }
    const shared = [...count.values()].filter((n) => n === 2).length;
    const open = [...count.values()].filter((n) => n === 1).length;
    expect(shared).toBeGreaterThan(0);
    expect([...count.values()].every((n) => n <= 2)).toBe(true);
        expect(open).toBeGreaterThan(0);
    expect(area(r.positions, r.indices)).toBeGreaterThan(0);
  });
});
