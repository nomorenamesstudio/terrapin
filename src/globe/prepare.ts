// Pure world preparation, run in a worker: every country mesh is built once, the two
// microstate shape sets share the unchanged countries, and the compact country data
// travels back as typed arrays so the main thread never clones the 5 MB JSON object.
import { countryMeta } from '../data/hitTest';
import { MICROSTATES } from '../types';
import type { Country, WorldData } from '../types';
import { chunkBorders, overviewBorders } from './borders';
import { buildCountryMesh } from './mesh';

export const BORDER_TOLERANCES = [0.15, 0.06] as const;
// The small states are baked a hair above their hosts, so they can share one mesh and
// one draw call with Italy while still drawing over it.
export const MICRO_LIFT = 1.0002;
export const MICRO_BORDER_LIFT = 1.0003;

export type MeshData = {
  positions: Float32Array;
  uvs: Float32Array;
  play: Float32Array;
  indices: Uint32Array;
};
export type BorderData = { bands: Float32Array[]; detail: Float32Array[] };
export type PlayRange = { code: string; start: number; count: number };
export type CountryGroup = {
  mesh: MeshData;
  // Where each country sits in the merged vertex array, so a region can be switched by
  // rewriting the `play` attribute instead of rebuilding the meshes.
  ranges: PlayRange[];
  borders: BorderData;
};

export type PreparedGeometry = {
  // Everything whose shape is shared by every mode: no Italy, no microstates and no
  // Ukraine/Russia. Those are separate groups so their shapes can switch at runtime.
  land: CountryGroup;
  // The small states and Italy, in three shape modes. The small states carry their
  // drawing lift in the baked vertices, so each group is one draw call.
  micro: { base: CountryGroup; enlarged: CountryGroup; withoutVa: CountryGroup };
  crimea: { ukraine: CountryGroup; russia: CountryGroup };
};

export type CompactMeta = {
  code: string;
  name: string;
  playable: boolean;
  bbox: [number, number, number, number];
  area: number;
};
export type CompactWorld = {
  records: CompactMeta[];
  baseCount: number;
  variantCount: number;
  italyKeepVatican: number | null;
  crimeaRussia: number[];
  coords: Float64Array;
  ringOffsets: Uint32Array;
  polygonOffsets: Uint32Array;
  countryOffsets: Uint32Array;
};

type CountryMesh = ReturnType<typeof buildCountryMesh>;

export function compactWorld(data: WorldData): CompactWorld {
  const records: CompactMeta[] = [];
  const coords: number[] = [];
  const ringOffsets: number[] = [0];
  const polygonOffsets: number[] = [0];
  const countryOffsets: number[] = [0];
  const add = (c: Country): void => {
    const m = countryMeta(c);
    records.push({ code: c.code, name: c.name, playable: c.playable, ...m });
    for (const poly of c.polygons) {
      for (const ring of poly) {
        for (const [lon, lat] of ring) coords.push(lon, lat);
        ringOffsets.push(coords.length / 2);
      }
      polygonOffsets.push(ringOffsets.length - 1);
    }
    countryOffsets.push(polygonOffsets.length - 1);
  };
  for (const c of data.countries) add(c);
  const baseCount = records.length;
  for (const c of data.enlargedMicrostates) add(c);
  const variantCount = records.length - baseCount;
  let italyKeepVatican: number | null = null;
  if (data.italyKeepVatican) {
    italyKeepVatican = records.length;
    add(data.italyKeepVatican);
  }
  const crimeaRussia: number[] = [];
  for (const c of data.crimeaRussia ?? []) {
    crimeaRussia.push(records.length);
    add(c);
  }
  return {
    records,
    baseCount,
    variantCount,
    italyKeepVatican,
    crimeaRussia,
    coords: Float64Array.from(coords),
    ringOffsets: Uint32Array.from(ringOffsets),
    polygonOffsets: Uint32Array.from(polygonOffsets),
    countryOffsets: Uint32Array.from(countryOffsets),
  };
}

function mergeMeshes(list: { country: Country; mesh: CountryMesh; lift: number }[]): {
  mesh: MeshData;
  ranges: PlayRange[];
} {
  const totalVerts = list.reduce((n, { mesh }) => n + mesh.positions.length / 3, 0);
  const totalIndices = list.reduce((n, { mesh }) => n + mesh.indices.length, 0);
  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const play = new Float32Array(totalVerts);
  const indices = new Uint32Array(totalIndices);
  const ranges: PlayRange[] = [];
  let vAt = 0;
  let iAt = 0;
  for (const { country, mesh, lift } of list) {
    const verts = mesh.positions.length / 3;
    for (let i = 0; i < mesh.positions.length; i++)
      positions[vAt * 3 + i] = mesh.positions[i] * lift;
    uvs.set(mesh.uvs, vAt * 2);
    play.fill(country.playable ? 1 : 0, vAt, vAt + verts);
    ranges.push({ code: country.code, start: vAt, count: verts });
    for (let i = 0; i < mesh.indices.length; i++) indices[iAt + i] = mesh.indices[i] + vAt;
    vAt += verts;
    iAt += mesh.indices.length;
  }
  return { mesh: { positions, uvs, play, indices }, ranges };
}

/** Rewrites one merged mesh's per-vertex colour flags for a region, in place. */
export function applyPlayable(
  play: Float32Array,
  ranges: readonly PlayRange[],
  codes: ReadonlySet<string>,
): void {
  play.fill(0);
  for (const range of ranges)
    if (codes.has(range.code)) play.fill(1, range.start, range.start + range.count);
}

function mergeDetail(list: { mesh: CountryMesh; lift: number }[]): Float32Array {
  const total = list.reduce((n, { mesh }) => n + mesh.borders.length, 0);
  const merged = new Float32Array(total);
  let at = 0;
  for (const { mesh, lift } of list) {
    for (let i = 0; i < mesh.borders.length; i++) merged[at + i] = mesh.borders[i] * lift;
    at += mesh.borders.length;
  }
  return merged;
}

function borderSet(list: { country: Country; mesh: CountryMesh; lift: number }[]): BorderData {
  const countries = list.map((x) => x.country);
  const liftByCode = new Map(list.map((x) => [x.country.code, x.lift]));
  return {
    bands: BORDER_TOLERANCES.map((tolerance) =>
      overviewBorders(countries, tolerance, (code) => liftByCode.get(code) ?? 1),
    ),
    detail: [...chunkBorders(mergeDetail(list)).values()],
  };
}

function buildGroup(
  countries: Country[],
  meshFor: (c: Country) => CountryMesh,
  liftFor: (c: Country) => number = () => 1,
): CountryGroup {
  const list = countries.map((country) => ({
    country,
    mesh: meshFor(country),
    lift: liftFor(country),
  }));
  const merged = mergeMeshes(list);
  return { mesh: merged.mesh, ranges: merged.ranges, borders: borderSet(list) };
}

export function prepareGeometry(data: WorldData): PreparedGeometry {
  const baseMeshes = new Map<string, CountryMesh>();
  for (const c of data.countries) baseMeshes.set(c.code, buildCountryMesh(c));
  const variantMeshes = new Map<string, CountryMesh>();
  for (const c of data.enlargedMicrostates) variantMeshes.set(c.code, buildCountryMesh(c));
  const baseFor = (c: Country): CountryMesh => baseMeshes.get(c.code)!;
  const variantFor = (c: Country): CountryMesh => variantMeshes.get(c.code) ?? baseFor(c);

  const baseByCode = new Map(data.countries.map((c) => [c.code, c]));
  const variantByCode = new Map(data.enlargedMicrostates.map((c) => [c.code, c]));
  const special = new Set(['IT', 'UA', 'RU', ...MICROSTATES]);
  const land = data.countries.filter((c) => !special.has(c.code));

  const microCodes = [...MICROSTATES].filter((code) => code !== 'VA');
  const microBase = microCodes.map((code) => baseByCode.get(code)).filter(Boolean) as Country[];
  const microEnlarged = microCodes
    .map((code) => variantByCode.get(code))
    .filter(Boolean) as Country[];

  const vaBase = baseByCode.get('VA');
  const vaEnlarged = variantByCode.get('VA');

  const italyBase = baseByCode.get('IT');
  const italyEnlarged = variantByCode.get('IT');
  const italyWithoutVa = data.italyKeepVatican ?? italyEnlarged ?? italyBase;

  const groupList = (list: (Country | undefined)[]) =>
    list.filter(Boolean) as Country[];
  const microLift = (c: Country): number => (MICROSTATES.has(c.code) ? MICRO_LIFT : 1);

  const ukraine = ['UA', 'RU'].map((code) => baseByCode.get(code)).filter(Boolean) as Country[];
  const russia = data.crimeaRussia ?? [];

  return {
    land: buildGroup(land, baseFor),
    micro: {
      base: buildGroup(
        groupList([...microBase, italyBase, vaBase]),
        baseFor,
        microLift,
      ),
      enlarged: buildGroup(
        groupList([...microEnlarged, italyEnlarged, vaEnlarged]),
        variantFor,
        microLift,
      ),
      withoutVa: buildGroup(
        groupList([...microEnlarged, italyWithoutVa, vaBase]),
        (c) => {
          if (c.code === 'VA') return baseFor(c); // no enlarged Vatican when it is off
          if (c.code === 'IT' && c === italyWithoutVa) return buildCountryMesh(c);
          return variantFor(c);
        },
        microLift,
      ),
    },
    crimea: {
      ukraine: buildGroup(ukraine, baseFor),
      russia: buildGroup(russia, buildCountryMesh),
    },
  };
}
