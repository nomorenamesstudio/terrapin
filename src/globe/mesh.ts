// Country meshes on the unit sphere. Triangulation happens in lon/lat with earcut;
// interior edges longer than 2 degrees are split at their midpoint and the new vertex
// is normalised onto the sphere. Boundary edges are never split: they carry the rings
// that the hit test judges, so the detailed border lines and the fill edge are the
// judged outline. Only the far-view border bands use simplified copies (borders.ts).
import earcut from 'earcut';
import { SphereGeometry } from 'three';
import type { Country, LonLat, Ring } from '../types';

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const MAX_INTERIOR_EDGE_DEG = 2;

/**
 * Douglas-Peucker on the lon/lat plane for the drawn overview borders only. The
 * judged rings are untouched: hits always use the unsimplified data. Closed in,
 * closed out; a ring is never reduced below three points.
 */
export function simplifyRing(ring: Ring, toleranceDeg: number): Ring {
  if (ring.length <= 4) return ring;
  const pts = ring.slice(0, -1); // work on the open ring, close it again at the end
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    let worst = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = pts[i];
      const d =
        len === 0 ? Math.hypot(x - ax, y - ay) : Math.abs((x - ax) * dy - (y - ay) * dx) / len;
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > toleranceDeg && at > 0) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  const out: Ring = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
  if (out.length < 3) return ring;
  out.push(out[0]);
  return out;
}

export function lonLatToVec(p: LonLat): [number, number, number] {
  const lat = p[1] * DEG;
  const lon = p[0] * DEG;
  const cosLat = Math.cos(lat);
  return [cosLat * Math.sin(lon), Math.sin(lat), cosLat * Math.cos(lon)];
}

// three's sphere puts image longitude L at world longitude L+90; turn it back so the
// ocean map lines up with lonLatToVec and the land meshes.
export function oceanGeometry(radius: number): SphereGeometry {
  return new SphereGeometry(radius, 96, 48).rotateY(-Math.PI / 2);
}

export function vecToLonLat(v: [number, number, number]): LonLat {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [Math.atan2(v[0], v[2]) * RAD, Math.asin(v[1] / len) * RAD];
}

const edgeKey = (i: number, j: number): string => (i < j ? `${i}-${j}` : `${j}-${i}`);

export function buildCountryMesh(country: Country): {
  positions: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  borders: Float32Array;
} {
  const vec: number[] = []; // flat unit vectors, 3 per vertex
  const ll: number[] = []; // flat lon/lat, 2 per vertex
  const uv: number[] = []; // flat equirectangular uvs, 2 per vertex
  const boundary = new Set<string>(); // original ring edges; never split, never long
  const triangles: number[] = [];

  const addVertex = (lon: number, lat: number): number => {
    ll.push(lon, lat);
    uv.push(lon / 360 + 0.5, lat / 180 + 0.5);
    const v = lonLatToVec([lon, lat]);
    vec.push(v[0], v[1], v[2]);
    return ll.length / 2 - 1;
  };

  const dot = (i: number, j: number): number =>
    vec[i * 3] * vec[j * 3] + vec[i * 3 + 1] * vec[j * 3 + 1] + vec[i * 3 + 2] * vec[j * 3 + 2];

  const edgeDeg = (i: number, j: number): number =>
    Math.acos(Math.min(1, Math.max(-1, dot(i, j)))) * RAD;

  // A triangle's face is decided by the sign of the triple product a.(b x c):
  // positive is outward (right-hand rule on unit vectors). Computed in f64 before
  // positions are stored; Float32 storage blurs anything smaller than ~1e-6.
  const det = (i: number, j: number, k: number): number =>
    vec[i * 3] * (vec[j * 3 + 1] * vec[k * 3 + 2] - vec[j * 3 + 2] * vec[k * 3 + 1]) -
    vec[i * 3 + 1] * (vec[j * 3] * vec[k * 3 + 2] - vec[j * 3 + 2] * vec[k * 3]) +
    vec[i * 3 + 2] * (vec[j * 3] * vec[k * 3 + 1] - vec[j * 3 + 1] * vec[k * 3]);

  const emit = (i: number, j: number, k: number): void => {
    // Exactly-coplanar-with-origin triples (e.g. three points on one meridian) have no
    // face to orient and zero area: drop rather than let rounding noise pick a winding.
    const d = det(i, j, k);
    if (d === 0) return;
    if (d > 0) triangles.push(i, j, k);
    else triangles.push(i, k, j);
  };

  const split = (i: number, j: number, k: number): void => {
    let worst = 0;
    let wi = i;
    let wj = j;
    for (const [a, b] of [
      [i, j],
      [j, k],
      [k, i],
    ])
      if (edgeDeg(a, b) > worst) {
        worst = edgeDeg(a, b);
        wi = a;
        wj = b;
      }
    if (worst <= MAX_INTERIOR_EDGE_DEG) {
      emit(i, j, k);
      return;
    }
    // Boundary edges are <=0.5 degrees by the data contract, so a >2 degree edge must
    // be interior; if not, the data contract is broken and building must fail loudly.
    if (boundary.has(edgeKey(wi, wj)))
      throw new Error(`boundary edge over 2 degrees in ${country.code}`);
    const third = i !== wi && i !== wj ? i : j !== wi && j !== wj ? j : k;
    const m = addVertex((ll[wi * 2] + ll[wj * 2]) / 2, (ll[wi * 2 + 1] + ll[wj * 2 + 1]) / 2);
    split(wi, m, third);
    split(m, wj, third);
  };

  for (const poly of country.polygons) {
    const ringStarts: number[] = [];
    for (const ring of poly) {
      const first = addVertex(ring[0][0], ring[0][1]);
      ringStarts.push(first);
      for (let n = 1; n < ring.length - 1; n++) {
        const idx = addVertex(ring[n][0], ring[n][1]);
        boundary.add(edgeKey(idx - 1, idx));
      }
      boundary.add(edgeKey(first + ring.length - 2, first)); // closing edge
    }
    // earcut works on this polygon alone: flat coords plus hole start indices.
    const coords: number[] = [];
    for (let v = ringStarts[0]; v < ll.length / 2; v++) coords.push(ll[v * 2], ll[v * 2 + 1]);
    const holes = ringStarts.slice(1).map((s) => s - ringStarts[0]);
    // earcut's indices are relative to this polygon; the mesh is global — offset them.
    const base = ringStarts[0];
    const flat = earcut(coords, holes, 2);
    for (let t = 0; t < flat.length; t += 3)
      split(base + flat[t], base + flat[t + 1], base + flat[t + 2]);
  }

  // Border lines: consecutive ring points as segment pairs, lifted to the sphere.
  const borders: number[] = [];
  for (const poly of country.polygons)
    for (const ring of poly)
      for (let n = 0; n < ring.length - 1; n++) {
        const a = lonLatToVec(ring[n]);
        const b = lonLatToVec(ring[n + 1]);
        borders.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      }

  return {
    positions: new Float32Array(vec),
    uvs: new Float32Array(uv),
    indices: new Uint32Array(triangles),
    borders: new Float32Array(borders),
  };
}
