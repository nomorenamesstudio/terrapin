// Builds public/data/world.json from Natural Earth 5.1.2 GeoJSON: one shared world file
// for every region (the download is about the same as the v1 Europe file, so switching
// region needs no second fetch or reload).
// Downloads are cached in .cache/ (gitignored) and treated as data only.
// Sources: Ukraine, Russia, Cyprus, Morocco and Western Sahara from the _ukr variant
// (Crimea = Ukraine, whole-island Cyprus, Western Sahara separate from Morocco per the
// UN position); everything else from the 10m and 50m defaults.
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
const FILES = ['ne_10m_admin_0_countries_ukr', 'ne_10m_admin_0_countries', 'ne_50m_admin_0_countries'];

// The 197 playable codes, exactly the World region list.
const PLAYABLE = new Set(REGION_CODES.world);
// The default file merges most of Western Sahara into Morocco and leaves only a shard
// as EH; the _ukr variant carries the correct separate territory.
const FROM_UKR = new Set(['UA', 'RU', 'CY', 'MA', 'EH']);
// Northern Cyprus, the UN buffer zone and the two British sovereign base areas:
// dropped from the 10m default when they would overlap the whole-island _ukr Cyprus.
const DROPPABLE_CYPRUS = new Set(['CYN', 'CNM', 'WSB', 'ESB']);
// Somaliland is drawn and judged as Somalia (the owner's UN-position call).
const MERGE_INTO: Record<string, string> = { SOL: 'SO' };
const BOX: [number, number, number, number] = [-35, 27, 70, 82]; // lon min, lat min, lon max, lat max
const SMALL_KM2 = 30_000; // small states and many-islet states get 10m detail wherever they are
const MAX_EDGE_DEG = 0.499; // target segment length; stays <= 0.5 after rounding to 5 decimals
const RAD_TO_DEG = 180 / Math.PI;
const EARTH_RADIUS_KM = 6371;
const MIN_MICROSTATE_KM = 30; // owner value: every microstate at least this far across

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

// Equivalent-circle diameter in km of a feature's raw geometry.
function diameterKm(f: NEFeature): number {
  return 2 * Math.sqrt(areaKm2(f) / Math.PI);
}

function centroidOf(f: NEFeature): [number, number] {
  let lon = 0;
  let lat = 0;
  let n = 0;
  eachRing(f, (ring) => {
    for (const p of ring) {
      lon += p[0];
      lat += p[1];
      n++;
    }
  });
  return [lon / n, lat / n];
}

// Scales a feature's whole geometry about its centre ON THE SPHERE, along the
// geodesics centre->vertex (geoInterpolate extrapolates past t=1). All islands of a
// feature scale about the one common centre. Never called with scale < 1.
function scaled(f: NEFeature, scale: number): NEFeature {
  const c = centroidOf(f);
  const mapRing = (ring: RawRing): RawRing =>
    ring.map((p) => (geoDistance(c, p) === 0 ? p : geoInterpolate(c, p)(scale)));
  const geometry = f.geometry;
  if (!geometry) return f;
  if (geometry.type === 'Polygon')
    return {
      properties: f.properties,
      geometry: { type: 'Polygon', coordinates: geometry.coordinates.map(mapRing) },
    };
  return {
    properties: f.properties,
    geometry: {
      type: 'MultiPolygon',
      coordinates: geometry.coordinates.map((rings) => rings.map(mapRing)),
    },
  };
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
  const ten = await load(FILES[1]);
  const fifty = await load(FILES[2]);

  const countries: Country[] = [];
  const includedA3 = new Set<string>();
  const seen = new Map<string, string>(); // code -> name, to fail loudly on duplicates
  const dropped: string[] = [];
  const rawForVariants = new Map<string, NEFeature>(); // raw features behind IT and the six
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
  for (const f of ten) considerPrimary(f);
  for (const f of fifty) considerPrimary(f);

  const add = (fRaw: NEFeature): void => {
    const a3 = prop(fRaw, 'ADM0_A3');
    const mergedInto = MERGE_INTO[a3];
    const polygons = polygonsOf(fRaw);
    if (polygons.length === 0) return; // feature with no usable land
    if (mergedInto) {
      const target = byCode(mergedInto);
      if (target) {
        target.polygons.push(...polygons);
        includedA3.add(a3);
        return;
      }
    }
    const iso = mergedInto ?? codeOf(fRaw);
    const name =
      prop(fRaw, 'NAME_LONG') || prop(fRaw, 'NAME') || prop(fRaw, 'ADMIN') || iso;
    const primary = primaryA3.get(iso);
    // Only the primary feature for an ISO code keeps it; fragments get a unique X- code.
    let code = primary && a3 !== primary.a3 ? `X-${a3}` : iso;
    if (seen.has(code)) code = `X-${a3}`;
    if (seen.has(code)) throw new Error(`duplicate code ${code} for ${name}`);
    seen.set(code, name);
    includedA3.add(a3);
    // the base data is true size; the enlarged variants are rebuilt from these raws
    if (code === 'IT' || MICROSTATES.has(code)) rawForVariants.set(code, fRaw);
    countries.push({ code, name, playable: PLAYABLE.has(code), polygons });
  };

  // 1. Ukraine, Russia and Cyprus from the _ukr variant.
  for (const f of ukr) if (FROM_UKR.has(codeOf(f))) add(f);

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
    if (a3 === 'ATA' || includedA3.has(a3) || FROM_UKR.has(codeOf(f))) continue;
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
    if (a3 === 'ATA' || includedA3.has(a3) || DROPPABLE_CYPRUS.has(a3)) continue;
    add(f);
  }

  // The enlarged set: the six microstates scaled about their own centre (from the raw
  // features, before densify, so the 0.5 deg edge contract still holds after scaling),
  // then the hosts whose true-size holes are stale under the larger shapes. Only those
  // countries are stored; everything else is shared with the base world.
  const variants: Country[] = [];
  for (const code of MICROSTATES) {
    const f = rawForVariants.get(code);
    if (!f) continue;
    const d = diameterKm(f);
    if (d >= MIN_MICROSTATE_KM) continue; // already big enough: never shrink one
    const polygons = polygonsOf(scaled(f, MIN_MICROSTATE_KM / d));
    const base = byCode(code)!;
    if (polygons.length > 0) variants.push({ ...base, polygons });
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

  for (const code of PLAYABLE) if (!seen.has(code)) throw new Error(`missing playable country ${code}`);

  const world: WorldData = { countries, enlargedMicrostates: variants };
  const json = JSON.stringify(world);
  await mkdir('public/data', { recursive: true });
  await writeFile('public/data/world.json', json);

  const points = countries.reduce(
    (n, c) => n + c.polygons.reduce((n2, p) => n2 + p.reduce((n3, r) => n3 + r.length, 0), 0),
    0,
  );
  const raw = Buffer.byteLength(json);
  const gz = gzipSync(json, { level: 9 }).length;
  const sizeOf = (c: Country): string => {
    const d = 2 * Math.sqrt((geoArea({ type: 'MultiPolygon', coordinates: c.polygons }) * EARTH_RADIUS_KM ** 2) / Math.PI);
    return d.toFixed(1);
  };
  const microSizes = [...MICROSTATES]
    .map((code) => {
      const trueSize = sizeOf(byCode(code)!);
      const big = variants.find((c) => c.code === code);
      return `${code} ${trueSize}/${big ? sizeOf(big) : trueSize} km`;
    })
    .join(', ');
  console.log(
    `world.json: ${countries.length} countries (${countries.filter((c) => c.playable).length} playable), ${points} points`,
  );
  console.log(`detail: ${countries.length - from10.size} from 50m/ukr, ${from10.size} from 10m`);
  if (dropped.length > 0) console.log(`dropped as overlapping _ukr Cyprus: ${dropped.join(', ')}`);
  for (const region of REGION_ORDER)
    console.log(`  ${region}: ${REGION_CODES[region].length} playable`);
  console.log(`microstates (true/enlarged km): ${microSizes}`);
  console.log(`variant countries: ${variants.length}, stale host holes dropped there: ${holesRemoved}`);
  console.log(`size: ${(raw / 1e6).toFixed(2)} MB raw, ${(gz / 1e6).toFixed(2)} MB gzipped`);
}

main();
