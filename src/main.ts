import { activeWorld, countryAt } from './data/hitTest';
import { attachControls } from './globe/controls';
import { createPins } from './globe/pins';
import { RULES, parseParams } from './game/rules';
import { commit, startRun } from './game/run';
import { createGlobe } from './globe/scene';
import type { WorldData } from './types';
import './style.css';

// Task 4 demo: no timer, no screens — a seeded flag order, the current flag above the
// dot, correct commits plant a pin and fill the country, wrong commits bounce.
// ?seed=...&level=easy|normal|hard picks the run; R restarts it.
async function main(): Promise<void> {
  const app = document.querySelector<HTMLElement>('#app')!;
  const canvas = document.querySelector<HTMLCanvasElement>('#globe')!;
  const status = document.querySelector<HTMLElement>('#status')!;
  const data = (await (await fetch('./data/europe.json')).json()) as WorldData;

  const params = parseParams(location.search, new Date());
  const rules = RULES[params.level];

  const globe = createGlobe(canvas, data);
  globe.setMicrostatesEnlarged(rules.enlargeMicrostates);
  globe.setBordersVisible(rules.showBorders);
  // One source of truth for shapes: the same rules flag feeds drawing and judging.
  const active = activeWorld(data, rules.enlargeMicrostates);

  const codes = active.countries.filter((c) => c.playable).map((c) => c.code);
  const names = new Map(active.countries.map((c) => [c.code, c.name]));
  let run = startRun(codes, params.seed, performance.now());

  const pins = createPins(globe);
  const showFlag = (code: string | null): void =>
    pins.setCurrent(code, rules.showPieceName && code ? names.get(code) : undefined);
  showFlag(run.order[run.index]);

  // At most one render per animation frame, however many input events arrive.
  let frame = 0;
  const requestRender = (): void => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      globe.render();
      pins.update();
    });
  };

  let statusTimer: ReturnType<typeof setTimeout> | undefined;
  const flash = (text: string): void => {
    status.textContent = text;
    requestRender();
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      status.textContent = '';
      requestRender();
    }, 1500);
  };

  const onCommit = (): void => {
    if (run.finishedMs !== null) return; // a finished run is frozen
    const view = globe.getView();
    const hit = countryAt(active, [view.lon, view.lat]);
    const expected = run.order[run.index];
    const { state, correct } = commit(run, hit?.code ?? null, rules, performance.now());
    run = state;
    if (correct) {
      pins.plant(expected, [view.lon, view.lat]);
      globe.fillCountry(expected);
      if (run.finishedMs !== null) {
        showFlag(null);
        flash('All 46 flags planted — press R to play again');
      } else {
        showFlag(run.order[run.index]);
      }
    } else {
      pins.bounce();
      flash(hit ? `Miss: ${hit.name}` : 'Miss: ocean');
    }
    requestRender();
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

  const restart = (): void => {
    globe.reset(); // clears fills; pins clear themselves through the globe's onReset
    run = startRun(codes, params.seed, performance.now());
    showFlag(run.order[run.index]);
    flash(`${params.level} · seed ${params.seed}`);
    requestRender();
  };
  window.addEventListener('keydown', (e) => {
    if (e.key === 'r' || e.key === 'R') restart();
  });

  // debug/testing hook; Task 5 turns this into a dev/test-build-only API
  (window as unknown as Record<string, unknown>).__terrapin = {
    view: () => globe.getView(),
    snapshot: () => globe.snapshot(),
  };

  window.addEventListener('resize', requestRender);
  globe.render();
  pins.update();
}

void main();
