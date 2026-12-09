import '@fontsource/fraunces/latin-800.css';
import '@fontsource/figtree/latin-500.css';
import { activeWorld, countryAt } from '../data/hitTest';
import { loadWorld } from '../data/loadWorld';
import { attachControls } from '../globe/controls';
import { createZenGlobe } from './globe';
import type { Country, LonLat, View } from '../types';
import './zen.css';

type DevApi = {
  setView(v: View): void;
  getView(): View;
  paint(code: string, pin: LonLat): void;
  finishPaint(): void;
  paintCentre(): Country | null;
  stats(): ReturnType<Awaited<ReturnType<typeof createZenGlobe>>['stats']>;
  surfaceHeight(lon: number, lat: number): number;
  elevationAt(lon: number, lat: number): number;
  cameraDistance(): number;
};

declare global {
  interface Window {
    zen: DevApi;
  }
}

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#globe')!;
  const status = document.querySelector<HTMLElement>('#status')!;
  const { data, geometry } = await loadWorld(
    new URL('data/world.json', document.baseURI).href,
  );
  // Zen is a relaxing mode: the enlarged small states make Vatican, Monaco and the
  // island states hittable, and hit testing uses exactly the shapes the id pass draws.
  const active = activeWorld(data, true);
  const globe = await createZenGlobe(canvas, active.countries, geometry);

  let view: View = { lon: 10, lat: 48, zoom: 1.35 };
  globe.setView(view);
  view = globe.getView();

  const paintCentre = (): Country | null => {
    const country = countryAt(active, [view.lon, view.lat]);
    if (country) {
      globe.paint(country.code, [view.lon, view.lat]);
      status.textContent = country.name;
      status.classList.add('named');
    } else {
      status.textContent = 'ocean';
      status.classList.remove('named');
    }
    return country;
  };

  attachControls(
    canvas,
    () => view,
    (next) => {
      globe.setView(next);
      view = globe.getView();
    },
    paintCentre,
  );

  window.zen = {
    setView(next: View): void {
      globe.setView(next);
      view = globe.getView();
    },
    getView(): View {
      return globe.getView();
    },
    paint(code: string, pin: LonLat): void {
      globe.paint(code, pin);
    },
    finishPaint(): void {
      globe.finishPaint();
    },
    paintCentre,
    stats(): ReturnType<ZenApi['stats']> {
      return globe.stats();
    },
    surfaceHeight(lon: number, lat: number): number {
      return globe.surfaceHeight(lon, lat);
    },
    elevationAt(lon: number, lat: number): number {
      return globe.elevationAt(lon, lat);
    },
    cameraDistance(): number {
      return globe.cameraDistance();
    },
  };

  canvas.focus({ preventScroll: true });
  document.documentElement.dataset.ready = '1';
}

type ZenApi = NonNullable<typeof window.zen>;

void main().catch((error: unknown) => {
  const status = document.querySelector<HTMLElement>('#status');
  if (status) status.textContent = error instanceof Error ? error.message : String(error);
  console.error(error);
});
