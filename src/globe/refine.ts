// Splits long triangle edges so a mesh can follow a surface it is only sampled on at its
// vertices. Edges are split per edge (shared by both neighbours), so there are no cracks.
// New vertices sit on the straight chord's midpoint pushed back to the average radius, and
// copy the `ids` value of the edge's first vertex (each country owns its own vertices).
export type Refined = { positions: Float32Array; ids: Float32Array; indices: Uint32Array };

export function refineLongEdges(
  positions: Float32Array,
  ids: Float32Array,
  indices: Uint32Array,
  maxEdge: number,
): Refined {
  const pos = Array.from(positions);
  const id = Array.from(ids);
  let tris = Array.from(indices);
  const dist = (a: number, b: number): number =>
    Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]);

  // Each pass halves every over-long edge, so a handful of passes is enough.
  for (let pass = 0; pass < 12; pass++) {
    const mids = new Map<number, number>();
    const stride = pos.length / 3 + 1e6; // key = low * stride + high, unique for this pass
    const key = (a: number, b: number): number => (a < b ? a * stride + b : b * stride + a);
    const midOf = (a: number, b: number): number => {
      const k = key(a, b);
      const found = mids.get(k);
      if (found !== undefined) return found;
      const mx = (pos[a * 3] + pos[b * 3]) / 2;
      const my = (pos[a * 3 + 1] + pos[b * 3 + 1]) / 2;
      const mz = (pos[a * 3 + 2] + pos[b * 3 + 2]) / 2;
      const rAvg = (Math.hypot(pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2]) +
        Math.hypot(pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2])) / 2;
      const scale = rAvg / (Math.hypot(mx, my, mz) || 1);
      const index = pos.length / 3;
      pos.push(mx * scale, my * scale, mz * scale);
      id.push(id[a]);
      mids.set(k, index);
      return index;
    };
    const isLong = (a: number, b: number): boolean => dist(a, b) > maxEdge;
    // Decide every edge first, so both triangles sharing it agree.
    const split = new Set<number>();
    for (let t = 0; t < tris.length; t += 3)
      for (let e = 0; e < 3; e++) {
        const a = tris[t + e];
        const b = tris[t + ((e + 1) % 3)];
        if (isLong(a, b)) split.add(key(a, b));
      }
    if (split.size === 0) break;

    const next: number[] = [];
    for (let t = 0; t < tris.length; t += 3) {
      const v = [tris[t], tris[t + 1], tris[t + 2]];
      // m[e] is the midpoint of edge v[e] -> v[e+1], or -1.
      const m = [0, 1, 2].map((e) => {
        const a = v[e];
        const b = v[(e + 1) % 3];
        return split.has(key(a, b)) ? midOf(a, b) : -1;
      });
      const count = m.filter((x) => x >= 0).length;
      if (count === 0) {
        next.push(v[0], v[1], v[2]);
      } else if (count === 3) {
        next.push(v[0], m[0], m[2], m[0], v[1], m[1], m[2], m[1], v[2], m[0], m[1], m[2]);
      } else if (count === 1) {
        const e = m.findIndex((x) => x >= 0);
        const a = v[e];
        const b = v[(e + 1) % 3];
        const c = v[(e + 2) % 3];
        next.push(a, m[e], c, m[e], b, c);
      } else {
        // Two split edges meet at corner S; the unsplit edge is Q -> P.
        const u = m.findIndex((x) => x < 0);
        const q = v[u];
        const p = v[(u + 1) % 3];
        const s = v[(u + 2) % 3];
        const mA = m[(u + 1) % 3]; // on p -> s
        const mB = m[(u + 2) % 3]; // on s -> q
        next.push(mA, s, mB, p, mA, q, mA, mB, q);
      }
    }
    tris = next;
  }
  return { positions: Float32Array.from(pos), ids: Float32Array.from(id), indices: Uint32Array.from(tris) };
}

/** refineLongEdges in a worker; falls back to the main thread where workers fail. */
export function refineInWorker(
  positions: Float32Array,
  ids: Float32Array,
  indices: Uint32Array,
  maxEdge: number,
): Promise<Refined> {
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./refine-worker.ts', import.meta.url), { type: 'module' });
    } catch {
      resolve(refineLongEdges(positions, ids, indices, maxEdge));
      return;
    }
    worker.onmessage = (e: MessageEvent<Refined>) => {
      worker.terminate();
      resolve(e.data);
    };
    worker.onerror = () => {
      worker.terminate();
      resolve(refineLongEdges(positions, ids, indices, maxEdge));
    };
    // copies, not transfers: the prepared meshes are reused by later globes
    worker.postMessage({ positions, ids, indices, maxEdge });
  });
}
