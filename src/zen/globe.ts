// Zen's globe is the shared cork renderer with Zen's closest zoom, full Zen terrain
// grid and animated paint reveal. Speedrun's Cork style uses the same renderer
// through src/globe/cork-globe.ts, so the look and the judged shapes stay identical.
import { createCorkGlobe, type CorkGlobe } from '../globe/cork-globe';
import { ZEN_MIN_ZOOM } from './config';
import type { PreparedGeometry } from '../globe/prepare';
import type { Country, LonLat, View } from '../types';
import type { CrimeaChoice } from '../worldview';

export type ZenGlobe = {
  setView(v: View): void;
  getView(): View;
  paint(code: string, pin: LonLat): void;
  finishPaint(): void;
  /** Testing hook: pin the active reveal at an age so screenshots can show mid-spread. */
  holdPaint(ageMs: number): void;
  reset(): void;
  surfaceHeight(lon: number, lat: number): number;
  elevationAt(lon: number, lat: number): number;
  cameraDistance(): number;
  painted(): number;
  project(p: LonLat): { x: number; y: number; visible: boolean };
  /** Testing hook: ids sampled from the screen-space id pass. */
  idGrid(cols: number, rows: number, box?: { x: number; y: number; w: number; h: number }): number[];
  render(): void;
  onReset(cb: () => void): void;
  stats(): { renderer: string; triangles: number; calls: number; textures: number };
  dispose(): void;
};

export async function createZenGlobe(
  canvas: HTMLCanvasElement,
  countries: Country[],
  prepared: PreparedGeometry,
  opts: { crimea?: CrimeaChoice; vatican?: boolean } = {},
): Promise<ZenGlobe> {
  const globe: CorkGlobe = await createCorkGlobe(canvas, countries, prepared, {
    minZoom: ZEN_MIN_ZOOM,
    segments: 768,
    rings: 384,
    animate: true,
    theme: 'dark',
    crimea: opts.crimea,
    vatican: opts.vatican,
    grayUnplayable: false,
    bordersVisible: true,
    microstatesEnlarged: true,
    startView: { lon: 10, lat: 48, zoom: 1.5 },
  });
  return globe;
}
