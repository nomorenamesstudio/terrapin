// Pure world preparation, run in a worker: every country mesh is built once, the two
// microstate shape sets share the unchanged countries, and the compact country data
// travels back as typed arrays so the main thread never clones the 5 MB JSON object.
import { countryMeta } from '../data/hitTest';
import { MICROSTATES } from '../types';
import type { Country, WorldData } from '../types';
import { chunkBorders, overviewBorders } from './borders';
import { buildCountryMesh } from './mesh';

export const BORDER_TOLERANCES = [0.15, 0.06] as const;

export type MeshData = {
  positions: Float32Array;
  uvs: Float32Array;
  play: Float32Array;
  indices: Uint32Array;
};
export type BorderData = { bands: Float32Array[]; detail: Float32Array[] };
export type LandSetData = {
  land: MeshData;
  micro: MeshData;
  borders: BorderData;
  microBorders: BorderData;
};
export type PreparedGeometry = { base: LandSetData; variant: LandSetData | null };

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
  return {
    records,
    baseCount,
    coords: Float64Array.from(coords),
    ringOffsets: Uint32Array.from(ringOffsets),
    polygonOffsets: Uint32Array.from(polygonOffsets),
    countryOffsets: Uint32Array.from(countryOffsets),
  };
}

function mergeMeshes(list: { country: Country; mesh: CountryMesh }[]): MeshData {
  const totalVerts = list.reduce((n, { mesh }) => n + mesh.positions.length / 3, 0);
  const totalIndices = list.reduce((n, { mesh }) => n + mesh.indices.length, 0);
  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const play = new Float32Array(totalVerts);
  const indices = new Uint32Array(totalIndices);
  let vAt = 0;
  let iAt = 0;
  for (const { country, mesh } of list) {
    const verts = mesh.positions.length / 3;
    positions.set(mesh.positions, vAt * 3);
    uvs.set(mesh.uvs, vAt * 2);
    play.fill(country.playable ? 1 : 0, vAt, vAt + verts);
    for (let i = 0; i < mesh.indices.length; i++) indices[iAt + i] = mesh.indices[i] + vAt;
    vAt += verts;
    iAt += mesh.indices.length;
  }
  return { positions, uvs, play, indices };
}

function mergeDetail(list: { mesh: CountryMesh }[]): Float32Array {
  const total = list.reduce((n, { mesh }) => n + mesh.borders.length, 0);
  const merged = new Float32Array(total);
  let at = 0;
  for (const { mesh } of list) {
    merged.set(mesh.borders, at);
    at += mesh.borders.length;
  }
  return merged;
}

function borderSet(list: { country: Country; mesh: CountryMesh }[]): BorderData {
  const countries = list.map((x) => x.country);
  return {
    bands: BORDER_TOLERANCES.map((tolerance) => overviewBorders(countries, tolerance)),
    detail: [...chunkBorders(mergeDetail(list)).values()],
  };
}

function makeSet(
  countries: Country[],
  meshFor: (c: Country) => CountryMesh,
): LandSetData {
  const plain: { country: Country; mesh: CountryMesh }[] = [];
  const micro: { country: Country; mesh: CountryMesh }[] = [];
  for (const c of countries) {
    const entry = { country: c, mesh: meshFor(c) };
    (MICROSTATES.has(c.code) ? micro : plain).push(entry);
  }
  return {
    land: mergeMeshes(plain),
    micro: mergeMeshes(micro),
    borders: borderSet(plain),
    microBorders: borderSet(micro),
  };
}

export function prepareGeometry(data: WorldData): PreparedGeometry {
  const baseMeshes = new Map<string, CountryMesh>();
  for (const c of data.countries) baseMeshes.set(c.code, buildCountryMesh(c));
  const variantMeshes = new Map<string, CountryMesh>();
  for (const c of data.enlargedMicrostates) variantMeshes.set(c.code, buildCountryMesh(c));
  const baseFor = (c: Country): CountryMesh => baseMeshes.get(c.code)!;
  const variantFor = (c: Country): CountryMesh => variantMeshes.get(c.code) ?? baseFor(c);
  return {
    base: makeSet(data.countries, baseFor),
    variant:
      data.enlargedMicrostates.length > 0
        ? makeSet(
            data.countries.map((c) => data.enlargedMicrostates.find((v) => v.code === c.code) ?? c),
            variantFor,
          )
        : null,
  };
}
