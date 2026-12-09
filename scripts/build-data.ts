// Builds public/data/world.json from Natural Earth 5.1.2 GeoJSON: one shared world file
// for every region (the download is about the same as the v1 Europe file, so switching
// region needs no second fetch or reload).
// Downloads are cached in .cache/ (gitignored) and treated as data only.
// Sources: Ukraine, Russia, Cyprus, Morocco and Western Sahara from the _ukr variant
// (Crimea = Ukraine, whole-island Cyprus, Western Sahara separate from Morocco,
// Somaliland merged into Somalia); Israel, Palestine and Syria from the _pse variant
// (Golan = Syria, East Jerusalem = Palestine, West Jerusalem = Israel per the UN
// position); everything else from the 10m and 50m defaults. Kashmir is left as is.
// Detail is chosen per country: 10m near Europe, for small states (so islands and
// microstates stay recognisable), and 50m for large countries. Antarctica is dropped.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { geoArea, geoContains, geoDistance, geoInterpolate } from 'd3-geo';
import { MICROSTATES } from '../src/types.ts';
import { REGION_CODES, REGION_ORDER } from '../src/regions.ts';
import type { Country, LonLat, Polygon, Ring, WorldData } from '../src/types';

const VERSION = 'v5.1.2';
const BASE = `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${VERSION}/geojson`;
const FILES = [
  'ne_10m_admin_0_countries_ukr',
  'ne_10m_admin_0_countries_pse',
  'ne_10m_admin_0_countries',
  'ne_50m_admin_0_countries',
];

// The full playable codes, exactly the World region list.
const PLAYABLE = new Set(REGION_CODES.world);
// The default file merges most of Western Sahara into Morocco and leaves only a shard
// as EH; the _ukr variant carries the correct separate territory. It also carries
// Somaliland merged into Somalia and the whole island of Cyprus, so those two cannot
// leave a border line down the middle of the country.
const FROM_UKR = new Set(['UA', 'RU', 'CY', 'MA', 'EH', 'SO']);
// The _pse point-of-view variant is the only Natural Earth 5.1.2 file that follows the
// UN position for both the Golan (Syria) and East Jerusalem (Palestine), while keeping
// West Jerusalem in Israel. Kashmir is untouched.
const FROM_PSE = new Set(['IL', 'PS', 'SY']);
// Northern Cyprus, the UN buffer zone and the two British sovereign base areas:
// dropped from the 10m default when they would overlap the whole-island _ukr Cyprus.
const DROPPABLE_CYPRUS = new Set(['CYN', 'CNM', 'WSB', 'ESB']);
// Somaliland is already part of the _ukr Somalia feature; the default file's separate
// feature would duplicate that land and draw the internal border again.
const DROPPABLE_MERGED = new Set(['SOL']);
const BOX: [number, number, number, number] = [-35, 27, 70, 82]; // lon min, lat min, lon max, lat max
const SMALL_KM2 = 30_000; // small states and many-islet states get 10m detail wherever they are
const MAX_EDGE_DEG = 0.499; // target segment length; stays <= 0.5 after rounding to 5 decimals
const RAD_TO_DEG = 180 / Math.PI;
const EARTH_RADIUS_KM = 6371;
const MIN_MICROSTATE_KM = 30; // owner value: every small state's main island at least this far across
const MIN_MAIN_ISLAND_KM = 1; // below this an islet is scenery, not a main island to enlarge
const NEAR_OTHER_KM = 2; // a little air between an enlarged island and the next playable land

type RawRing = [number, number][];
type NEGeometry =
  | { type: 'Polygon'; coordinates: RawRing[] }
  | { type: 'MultiPolygon'; coordinates: RawRing[][] };
type NEFeature = {
  properties: Record<string, unknown>;
  geometry: NEGeometry | null;
};

const prop = (f: NEFeature, key: string): string => {
  const v = f.properties[key];
  return typeof v === 'string' ? v : '';
};

async function load(name: string): Promise<NEFeature[]> {
  const cached = `.cache/${name}.geojson`;
  try {
    return (JSON.parse(await readFile(cached, 'utf8')) as { features: NEFeature[] }).features;
  } catch {
    // not cached (or unreadable): download once
  }
  const res = await fetch(`${BASE}/${name}.geojson`);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${name}`);
  const text = await res.text();
  await mkdir('.cache', { recursive: true });
  await writeFile(cached, text);
  return (JSON.parse(text) as { features: NEFeature[] }).features;
}

function codeOf(f: NEFeature): string {
  const iso = prop(f, 'ISO_A2_EH');
  return /^[A-Z]{2}$/.test(iso) ? iso : `X-${prop(f, 'ADM0_A3')}`;
}

function eachRing(f: NEFeature, visit: (ring: RawRing) => void): void {
  if (!f.geometry) return;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const poly of polys) for (const ring of poly) visit(ring);
}

// A feature gets 10m detail only when one of its polygons is actually near Europe;
// a whole-feature bounding box would wrap the antimeridian (e.g. the US via Alaska)
// and pull far countries in at 10m.
function polygonNearBox(f: NEFeature, box: [number, number, number, number]): boolean {
  if (!f.geometry) return false;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const rings of polys) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const ring of rings)
      for (const [x, y] of ring) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    if (minX <= box[2] && maxX >= box[0] && minY <= box[3] && maxY >= box[1]) return true;
  }
  return false;
}

// d3-geo's geoArea is 4*pi for the complement when a ring is wound the other way;
// small features must not be mistaken for the whole planet.
function sphericalArea(f: NEFeature): number {
  if (!f.geometry) return 0;
  const area = geoArea(f.geometry as Parameters<typeof geoArea>[0]);
  return Math.min(area, 4 * Math.PI - area);
}

function areaKm2(f: NEFeature): number {
  return sphericalArea(f) * EARTH_RADIUS_KM ** 2;
}

const round = (p: [number, number]): LonLat => [
  Math.round(p[0] * 1e5) / 1e5,
  Math.round(p[1] * 1e5) / 1e5,
];

type RawPoly = RawRing[];

function rawPolygons(f: NEFeature): RawPoly[] {
  if (!f.geometry) return [];
  return f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
}

function polygonCentroid(poly: RawPoly): [number, number] {
  const ring = poly[0];
  let lon = 0;
  let lat = 0;
  for (const p of ring) {
    lon += p[0];
    lat += p[1];
  }
  return [lon / ring.length, lat / ring.length];
}

function polygonArea(poly: RawPoly): number {
  const area = geoArea({ type: 'Polygon', coordinates: poly } as Parameters<typeof geoArea>[0]);
  return Math.min(area, 4 * Math.PI - area);
}

function polygonDiameterKm(poly: RawPoly): number {
  return 2 * Math.sqrt((polygonArea(poly) * EARTH_RADIUS_KM ** 2) / Math.PI);
}

function polygonBbox(poly: RawPoly): [number, number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const ring of poly)
    for (const [x, y] of ring) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  return [minX, minY, maxX, maxY];
}

// d3-geo reads a ring's winding; reverse a raw Natural Earth polygon only when it is
// wound the wrong way, otherwise geoContains would mean "everywhere else".
function orientedPolygon(poly: RawPoly): RawPoly {
  const area = geoArea({ type: 'Polygon', coordinates: poly } as Parameters<typeof geoArea>[0]);
  return area > 2 * Math.PI ? poly.map((ring) => [...ring].reverse()) : poly;
}

function containsPoint(poly: RawPoly, p: [number, number]): boolean {
  return geoContains(
    { type: 'Polygon', coordinates: orientedPolygon(poly) } as Parameters<typeof geoContains>[0],
    p,
  );
}

// A scale centre on the island itself, so the player's dot at the enlarged centre is
// land. Some atoll rims have their vertex-average in the lagoon; those get a sampled
// interior point instead.
function polygonAnchor(poly: RawPoly): [number, number] {
  const c = polygonCentroid(poly);
  if (containsPoint(poly, c)) return c;
  const [minX, minY, maxX, maxY] = polygonBbox(poly);
  for (let i = 1; i < 40; i++)
    for (let j = 1; j < 40; j++) {
      const p: [number, number] = [
        minX + ((maxX - minX) * i) / 40,
        minY + ((maxY - minY) * j) / 40,
      ];
      if (containsPoint(poly, p)) return p;
    }
  return c;
}

// Scales one island about its own centre ON THE SPHERE, along the geodesics
// centre->vertex (geoInterpolate extrapolates past t=1). Never called with scale < 1.
function scaledPolygon(poly: RawPoly, centre: [number, number], scale: number): RawPoly {
  return poly.map((ring) =>
    ring.map((p) => (geoDistance(centre, p) === 0 ? p : geoInterpolate(centre, p)(scale))),
  );
}

function unwrapRing(ring: RawRing): [number, number][] {
  const out: [number, number][] = [[ring[0][0], ring[0][1]]];
  for (let i = 1; i < ring.length; i++) {
    let lon = ring[i][0];
    const prev = out[out.length - 1][0];
    while (lon - prev > 180) lon -= 360;
    while (lon - prev < -180) lon += 360;
    out.push([lon, ring[i][1]]);
  }
  return out;
}

// A scaled island near the antimeridian must not jump from 179.9 to -179.9: the
// longitude graph would draw a line around the world. Keep every point in range.
function fitsAntimeridian(poly: RawPoly): boolean {
  return poly.every((ring) =>
    unwrapRing(ring).every(([lon]) => lon >= -180 && lon <= 180),
  );
}

// Scaling about a point inside a concave island can leave a coastal capital outside the
// enlarged shape. Try interior candidates near the centre and keep the first whose
// enlargement still contains every original vertex.
function anchorForScale(poly: RawPoly, scale: number): [number, number] {
  const base = polygonAnchor(poly);
  const [minX, minY, maxX, maxY] = polygonBbox(poly);
  const candidates: [number, number][] = [base];
  for (let i = 1; i < 10; i++)
    for (let j = 1; j < 10; j++) {
      const p: [number, number] = [
        minX + ((maxX - minX) * i) / 10,
        minY + ((maxY - minY) * j) / 10,
      ];
      if (containsPoint(poly, p)) candidates.push(p);
    }
  candidates.sort((a, b) => geoDistance(base, a) - geoDistance(base, b));
  for (const anchor of candidates) {
    const enlarged = scaledPolygon(poly, anchor, scale);
    if (
      fitsAntimeridian(enlarged) &&
      poly.every((ring) => ring.every((p) => containsPoint(enlarged, p)))
    )
      return anchor;
  }
  return base;
}

// True when two land polygons share any area. Vertex and edge-midpoint sampling is
// enough at this scale; a bbox prefilter keeps it cheap.
function polygonsOverlap(a: RawPoly, b: RawPoly): boolean {
  const [ax0, ay0, ax1, ay1] = polygonBbox(a);
  const [bx0, by0, bx1, by1] = polygonBbox(b);
  if (ax0 > bx1 || ax1 < bx0 || ay0 > by1 || ay1 < by0) return false;
  const ga = { type: 'Polygon' as const, coordinates: orientedPolygon(a) };
  const gb = { type: 'Polygon' as const, coordinates: orientedPolygon(b) };
  const samples = (ring: RawRing): [number, number][] => {
    const out: [number, number][] = [];
    for (let i = 1; i < ring.length; i++) {
      const p = ring[i - 1];
      const q = ring[i];
      out.push(p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
    }
    return out;
  };
  for (const ring of a) for (const p of samples(ring)) if (geoContains(gb, p)) return true;
  for (const ring of b) for (const p of samples(ring)) if (geoContains(ga, p)) return true;
  return false;
}

// Closes the ring, rounds to 5 decimals and inserts great-circle points so no edge exceeds 0.5 deg.
function densify(raw: RawRing): LonLat[] {
  const pts =
    raw.length > 1 && raw[0][0] === raw[raw.length - 1][0] && raw[0][1] === raw[raw.length - 1][1]
      ? raw.slice(0, -1)
      : raw;
  if (pts.length < 3) return []; // degenerate ring
  const out: LonLat[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    out.push(round(a));
    const n = Math.ceil((geoDistance(a, b) * RAD_TO_DEG) / MAX_EDGE_DEG);
    if (n > 1) {
      const along = geoInterpolate(a, b);
      for (let k = 1; k < n; k++) out.push(round(along(k / n)));
    }
  }
  out.push(out[0]);
  return out;
}

function polygonsOf(f: NEFeature): Polygon[] {
  if (!f.geometry) return [];
  const rawPolys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const polys: Polygon[] = [];
  for (const rings of rawPolys) {
    const out: Ring[] = [];
    for (const ring of rings) {
      const d = densify(ring);
      if (d.length >= 4) out.push(d);
    }
    if (out.length > 0) polys.push(out);
  }
  // d3-geo winding: a polygon must have a small positive spherical area, else it is
  // wound the wrong way round and would "contain" the whole planet.
  for (const poly of polys) {
    const geo = { type: 'Polygon' as const, coordinates: poly };
    const area = geoArea(geo);
    if (!(area > 0 && area < 2 * Math.PI)) {
      for (const ring of poly) ring.reverse();
      const fixed = geoArea(geo);
      if (!(fixed > 0 && fixed < 2 * Math.PI))
        throw new Error(`unfixable winding in ${prop(f, 'NAME')} ring`);
    }
  }
  return polys;
}

async function main(): Promise<void> {
  const ukr = await load(FILES[0]);
  const pse = await load(FILES[1]);
  const ten = await load(FILES[2]);
  const fifty = await load(FILES[3]);

  const countries: Country[] = [];
  const includedA3 = new Set<string>();
  const seen = new Map<string, string>(); // code -> name, to fail loudly on duplicates
  const dropped: string[] = [];
  const rawForVariants = new Map<string, NEFeature>(); // raw features behind IT and the small states
  const byCode = (code: string): Country | undefined => countries.find((c) => c.code === code);

  // Some tiny dependencies share their parent's ISO code (Brazilian Island = BR,
  // Clipperton = FR, Australia's Indian Ocean Territories = AU). The largest feature
  // for an ISO code is the real country; the small ones get a unique X- code and are
  // drawn grey. This must not depend on source-file order: the island can be the one
  // selected for 10m while the mainland comes from 50m.
  const primaryA3 = new Map<string, { a3: string; area: number }>();
  const considerPrimary = (f: NEFeature): void => {
    const iso = prop(f, 'ISO_A2_EH');
    if (!/^[A-Z]{2}$/.test(iso)) return;
    const area = sphericalArea(f);
    const prev = primaryA3.get(iso);
    if (!prev || area > prev.area) primaryA3.set(iso, { a3: prop(f, 'ADM0_A3'), area });
  };
  for (const f of ukr) if (FROM_UKR.has(codeOf(f))) considerPrimary(f);
  for (const f of pse) if (FROM_PSE.has(codeOf(f))) considerPrimary(f);
  for (const f of ten) considerPrimary(f);
  for (const f of fifty) considerPrimary(f);

  const add = (fRaw: NEFeature): void => {
    const a3 = prop(fRaw, 'ADM0_A3');
    const iso = codeOf(fRaw);
    const name =
      prop(fRaw, 'NAME_LONG') || prop(fRaw, 'NAME') || prop(fRaw, 'ADMIN') || iso;
    const primary = primaryA3.get(iso);
    // Only the primary feature for an ISO code keeps it; fragments get a unique X- code.
    let code = primary && a3 !== primary.a3 ? `X-${a3}` : iso;
    if (seen.has(code)) code = `X-${a3}`;
    if (seen.has(code)) throw new Error(`duplicate code ${code} for ${name}`);
    const polygons = polygonsOf(fRaw);
    if (polygons.length === 0) return; // feature with no usable land
    seen.set(code, name);
    includedA3.add(a3);
    // the base data is true size; the enlarged variants are rebuilt from these raws
    if (code === 'IT' || MICROSTATES.has(code)) rawForVariants.set(code, fRaw);
    countries.push({ code, name, playable: PLAYABLE.has(code), polygons });
  };

  // 1. Ukraine, Russia, Cyprus and Somalia (with Somaliland) from the _ukr variant,
  // plus Israel, Palestine and Syria from the _pse variant (Golan and East Jerusalem).
  for (const f of ukr) if (FROM_UKR.has(codeOf(f))) add(f);
  for (const f of pse) if (FROM_PSE.has(codeOf(f))) add(f);

  const cyprus = byCode('CY');
  if (!cyprus) throw new Error('no Cyprus in the _ukr file');
  const cyprusGeo = { type: 'MultiPolygon' as const, coordinates: cyprus.polygons };

  const overlapsCyprus = (f: NEFeature): boolean => {
    let inside = false;
    eachRing(f, (ring) => {
      if (inside) return;
      for (const p of ring)
        if (geoContains(cyprusGeo, p)) {
          inside = true;
          return;
        }
    });
    return inside;
  };

  const wants10m = (f: NEFeature): boolean =>
    polygonNearBox(f, BOX) || areaKm2(f) < SMALL_KM2;

  // 2. Near Europe and small states from the 10m default; the 50m file fills the rest.
  const from10 = new Set<string>();
  for (const f of ten) {
    const a3 = prop(f, 'ADM0_A3');
    if (
      a3 === 'ATA' ||
      includedA3.has(a3) ||
      FROM_UKR.has(codeOf(f)) ||
      FROM_PSE.has(codeOf(f)) ||
      DROPPABLE_MERGED.has(a3)
    )
      continue;
    if (DROPPABLE_CYPRUS.has(a3)) {
      if (overlapsCyprus(f)) {
        dropped.push(`${prop(f, 'NAME')} (${a3})`);
        continue;
      }
    }
    if (wants10m(f)) {
      add(f);
      from10.add(a3);
    }
  }

  // 3. Everything else from the 50m default.
  for (const f of fifty) {
    const a3 = prop(f, 'ADM0_A3');
    if (
      a3 === 'ATA' ||
      includedA3.has(a3) ||
      DROPPABLE_CYPRUS.has(a3) ||
      DROPPABLE_MERGED.has(a3)
    )
      continue;
    add(f);
  }

  // The enlarged set, built from the raw features before densify so the 0.5 deg edge
  // contract still holds after scaling. Every main island is scaled about a point on
  // itself (never the group about one centre), and an island that would touch other
  // playable land is grown only as far as that boundary allows. The six v1 microstates
  // keep their deliberate host overlap.
  const variants: Country[] = [];
  const otherLand = countries
    .filter((c) => c.playable)
    .flatMap((c) => c.polygons.map((poly) => ({ code: c.code, poly })));
  const enlargedLand: RawPoly[] = [];
  const hosted = new Set(['VA', 'MC', 'SM', 'LI', 'AD']);

  const overlapsAny = (
    poly: RawPoly,
    centre: [number, number],
    scale: number,
    code: string,
  ): boolean => {
    const scaled = scaledPolygon(poly, centre, scale);
    for (const other of otherLand)
      if (other.code !== code && polygonsOverlap(scaled, other.poly)) return true;
    for (const other of enlargedLand) if (polygonsOverlap(scaled, other)) return true;
    return false;
  };
  const clearScale = (
    poly: RawPoly,
    centre: [number, number],
    target: number,
    code: string,
  ): number => {
    if (!overlapsAny(poly, centre, target, code)) return target;
    let lo = 1;
    let hi = target;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (overlapsAny(poly, centre, mid, code)) hi = mid;
      else lo = mid;
    }
    return lo * 0.99; // a hair of air, so the drawn coast does not touch the neighbour
  };

  for (const code of MICROSTATES) {
    const f = rawForVariants.get(code);
    if (!f) throw new Error(`no raw feature for small state ${code}`);
    const polys = rawPolygons(f);
    const diameters = polys.map(polygonDiameterKm);
    const target = MIN_MICROSTATE_KM / Math.max(...diameters);
    if (target <= 1) continue; // already big enough: never shrink one

    // One main island per cluster: the largest first, then any island whose own centre
    // is at least a rule-width from every island already chosen.
    const anchors: [number, number][] = [];
    const chosen = new Map<number, [number, number]>();
    const order = polys.map((_, i) => i).sort((a, b) => diameters[b] - diameters[a]);
    for (const i of order) {
      if (!hosted.has(code) && diameters[i] < MIN_MAIN_ISLAND_KM) continue;
      const anchor = polygonAnchor(polys[i]);
      if (anchors.some((a) => geoDistance(a, anchor) * EARTH_RADIUS_KM < MIN_MICROSTATE_KM + NEAR_OTHER_KM))
        continue;
      anchors.push(anchor);
      chosen.set(i, anchor);
    }

    const outPolys = polys.map((poly, i) => {
      if (!chosen.has(i)) return poly;
      const wanted = MIN_MICROSTATE_KM / diameters[i];
      if (wanted <= 1) return poly;
      const anchor = anchorForScale(poly, wanted);
      const scale = hosted.has(code) ? wanted : clearScale(poly, anchor, wanted, code);
      return scaledPolygon(poly, anchor, scale);
    });
    const polygons = polygonsOf({
      properties: f.properties,
      geometry: { type: 'MultiPolygon', coordinates: outPolys },
    });
    const base = byCode(code)!;
    if (polygons.length > 0) {
      variants.push({ ...base, polygons });
      for (const poly of outPolys) enlargedLand.push(poly);
    }
  }
  const enlargedGeos = variants.map((v) => ({
    type: 'MultiPolygon' as const,
    coordinates: v.polygons,
  }));
  let holesRemoved = 0;
  for (const code of rawForVariants.keys()) {
    if (MICROSTATES.has(code)) continue;
    const base = byCode(code)!;
    const polygons = base.polygons.map((poly) => {
      if (poly.length <= 1) return poly;
      const kept = [poly[0]];
      for (let h = 1; h < poly.length; h++) {
        const ring = poly[h];
        const cx = ring.reduce((n, p) => n + p[0], 0) / ring.length;
        const cy = ring.reduce((n, p) => n + p[1], 0) / ring.length;
        if (!enlargedGeos.some((g) => geoContains(g as Parameters<typeof geoContains>[0], [cx, cy])))
          kept.push(ring); // unrelated holes (Lesotho, Baikonur, Bir Tawil) stay
        else holesRemoved++;
      }
      return kept;
    });
    variants.push({ ...base, polygons });
  }

  // With Vatican City switched off, Italy must keep the real Vatican hole while San
  // Marino stays enlarged with its stale hole removed. Both holes are cut out of the
  // same Italian polygon in Natural Earth.
  const baseItaly = byCode('IT')!;
  const baseVatican = byCode('VA')!;
  const vaticanGeo = { type: 'MultiPolygon' as const, coordinates: baseVatican.polygons };
  const otherEnlarged = variants.filter((c) => c.code !== 'IT' && c.code !== 'VA');
  const italyKeepVatican: Country = {
    ...baseItaly,
    polygons: baseItaly.polygons.map((poly) => {
      if (poly.length <= 1) return poly;
      const kept = [poly[0]];
      for (let h = 1; h < poly.length; h++) {
        const ring = poly[h];
        const cx = ring.reduce((n, p) => n + p[0], 0) / ring.length;
        const cy = ring.reduce((n, p) => n + p[1], 0) / ring.length;
        const vatican = geoContains(
          vaticanGeo as Parameters<typeof geoContains>[0],
          [cx, cy],
        );
        if (vatican) kept.push(ring);
        else if (
          !otherEnlarged.some((c) =>
            geoContains({ type: 'MultiPolygon', coordinates: c.polygons }, [cx, cy]),
          )
        )
          kept.push(ring);
      }
      return kept;
    }),
  };

  // The default Natural Earth files put Crimea in Russia; the _ukr variant puts it in
  // Ukraine. The Russia view uses this whole-country pair so fill, borders and the hit
  // test all swap together, and the isthmus stays continuous inside each country.
  const defaultUA = ten.find((f) => prop(f, 'ISO_A2_EH') === 'UA');
  const defaultRU = ten.find((f) => prop(f, 'ISO_A2_EH') === 'RU');
  if (!defaultUA || !defaultRU) throw new Error('no default Ukraine/Russia features');
  const crimeaRussia: Country[] = [defaultUA, defaultRU].map((f) => {
    const code = codeOf(f);
    const polygons = polygonsOf(f);
    if (polygons.length === 0) throw new Error(`no Crimea view geometry for ${code}`);
    return {
      code,
      name: prop(f, 'NAME_LONG') || prop(f, 'NAME') || code,
      playable: PLAYABLE.has(code),
      polygons,
    };
  });

  for (const code of PLAYABLE) if (!seen.has(code)) throw new Error(`missing playable country ${code}`);

  const world: WorldData = {
    countries,
    enlargedMicrostates: variants,
    italyKeepVatican,
    crimeaRussia,
  };
  const json = JSON.stringify(world);
  await mkdir('public/data', { recursive: true });
  await writeFile('public/data/world.json', json);

  const points = countries.reduce(
    (n, c) => n + c.polygons.reduce((n2, p) => n2 + p.reduce((n3, r) => n3 + r.length, 0), 0),
    0,
  );
  const raw = Buffer.byteLength(json);
  const gz = gzipSync(json, { level: 9 }).length;
  const maxIslandKm = (c: Country): number =>
    Math.max(
      ...c.polygons.map((poly) => {
        const area = geoArea({ type: 'Polygon', coordinates: poly });
        return 2 * Math.sqrt((Math.min(area, 4 * Math.PI - area) * EARTH_RADIUS_KM ** 2) / Math.PI);
      }),
    );
  const smallSizes = [...MICROSTATES]
    .map((code) => {
      const trueSize = maxIslandKm(byCode(code)!);
      const big = variants.find((c) => c.code === code);
      return `${code} ${trueSize.toFixed(1)}/${(big ? maxIslandKm(big) : trueSize).toFixed(1)}`;
    })
    .join(', ');
  console.log(
    `world.json: ${countries.length} countries (${countries.filter((c) => c.playable).length} playable), ${points} points`,
  );
  console.log(`detail: ${countries.length - from10.size} from 50m/ukr, ${from10.size} from 10m`);
  if (dropped.length > 0) console.log(`dropped as overlapping _ukr Cyprus: ${dropped.join(', ')}`);
  for (const region of REGION_ORDER)
    console.log(`  ${region}: ${REGION_CODES[region].length} playable`);
  console.log(`small states, largest island true/enlarged km: ${smallSizes}`);
  console.log(`variant countries: ${variants.length}, stale host holes dropped there: ${holesRemoved}`);
  console.log(`size: ${(raw / 1e6).toFixed(2)} MB raw, ${(gz / 1e6).toFixed(2)} MB gzipped`);
}

main();
