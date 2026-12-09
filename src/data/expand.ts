// Turns the worker's compact typed arrays back into the normal Country objects the
// game draws and judges. Sliced so no one task holds the main thread for long.
import type { CompactWorld } from '../globe/prepare';
import type { Country, LonLat, Polygon, WorldData } from '../types';
import { setCountryMeta } from './hitTest';

const FRAME_MS = 8;
const yieldNow = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export async function expandWorld(compact: CompactWorld): Promise<WorldData> {
  const all: Country[] = [];
  let sliceStart = performance.now();
  const maybeYield = async (): Promise<void> => {
    if (performance.now() - sliceStart < FRAME_MS) return;
    await yieldNow();
    sliceStart = performance.now();
  };

  for (let r = 0; r < compact.records.length; r++) {
    const meta = compact.records[r];
    const polygons: Polygon[] = [];
    for (let p = compact.countryOffsets[r]; p < compact.countryOffsets[r + 1]; p++) {
      const rings: LonLat[][] = [];
      for (let ri = compact.polygonOffsets[p]; ri < compact.polygonOffsets[p + 1]; ri++) {
        const start = compact.ringOffsets[ri];
        const end = compact.ringOffsets[ri + 1];
        const ring = new Array<LonLat>(end - start);
        for (let i = start; i < end; i++) {
          ring[i - start] = [compact.coords[i * 2], compact.coords[i * 2 + 1]];
          if ((i - start) % 8192 === 8191) await maybeYield();
        }
        rings.push(ring);
      }
      polygons.push(rings);
      await maybeYield();
    }
    const country: Country = {
      code: meta.code,
      name: meta.name,
      playable: meta.playable,
      polygons,
    };
    setCountryMeta(country, { bbox: meta.bbox, area: meta.area });
    all.push(country);
    await maybeYield();
  }
  const variantEnd = compact.baseCount + compact.variantCount;
  return {
    countries: all.slice(0, compact.baseCount),
    enlargedMicrostates: all.slice(compact.baseCount, variantEnd),
    italyKeepVatican:
      compact.italyKeepVatican === null ? undefined : all[compact.italyKeepVatican],
    crimeaRussia: compact.crimeaRussia.map((index) => all[index]),
  };
}
