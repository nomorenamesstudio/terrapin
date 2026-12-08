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
  const draw = (): void => globe.render();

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
    draw();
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
      draw();
    },
    onCommit,
  );
  window.addEventListener('resize', draw);
  draw();
}

void main();
