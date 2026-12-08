import { countryAt } from './data/hitTest';
import { attachControls } from './globe/controls';
import { createGlobe } from './globe/scene';
import type { WorldData } from './types';
import './style.css';

async function main(): Promise<void> {
  const app = document.querySelector<HTMLElement>('#app')!;
  const canvas = document.querySelector<HTMLCanvasElement>('#globe')!;
  const status = document.querySelector<HTMLElement>('#status')!;
  const data = (await (await fetch('./data/europe.json')).json()) as WorldData;

  const globe = createGlobe(canvas, data);

  // At most one render per animation frame, however many input events arrive.
  let frame = 0;
  const requestRender = (): void => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      globe.render();
    });
  };

  let statusTimer: ReturnType<typeof setTimeout> | undefined;
  const onCommit = (): void => {
    const view = globe.getView();
    const hit = countryAt(data, [view.lon, view.lat]);
    if (hit) {
      globe.fillCountry(hit.code);
      status.textContent = hit.playable ? `${hit.name} (${hit.code})` : `${hit.name} — not playable`;
    } else {
      status.textContent = 'Ocean';
    }
    requestRender();
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      status.textContent = '';
    }, 1500);
  };

  attachControls(
    app,
    () => globe.getView(),
    (v) => {
      globe.setView(v);
      requestRender();
    },
    onCommit,
  );
  window.addEventListener('resize', requestRender);
  globe.render();
}

void main();
