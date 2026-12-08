import { activeWorld, countryAt } from './data/hitTest';
import { attachControls } from './globe/controls';
import { createPins } from './globe/pins';
import { RULES, parseParams } from './game/rules';
import { commit, elapsedMs, formatTime, startRun } from './game/run';
import type { RunState } from './game/run';
import { createRecorder } from './game/replay';
import { loadBest, saveBest } from './game/storage';
import type { Country, Level, View, WorldData } from './types';
import { createHud } from './ui/hud';
import { createEndScreen, createStartScreen } from './ui/screens';
import { createGlobe } from './globe/scene';
import '@fontsource/fraunces/latin-800.css';
import '@fontsource/figtree/latin-500.css';
import '@fontsource/figtree/latin-600.css';
import '@fontsource/figtree/latin-800.css';
import './style.css';

const randomSeed = (): string =>
  (Date.now().toString(36) + Math.random().toString(36).slice(2, 8)).slice(0, 16);

async function main(): Promise<void> {
  const app = document.querySelector<HTMLElement>('#app')!;
  const canvas = document.querySelector<HTMLCanvasElement>('#globe')!;
  const response = await fetch('./data/europe.json');
  if (!response.ok) throw new Error(`map data: HTTP ${response.status}`);
  const data = (await response.json()) as WorldData;

  const params = parseParams(location.search);
  let level = params.level;
  let rules = RULES[level];
  let seed = params.seed ?? randomSeed(); // a URL seed seeds the first run only
  let started = 0;

  const globe = createGlobe(canvas, data);
  // One source of truth for shapes: the same rules flag feeds drawing and judging.
  let active: { countries: Country[] } = activeWorld(data, rules.enlargeMicrostates);
  const applyLevel = (): void => {
    globe.setMicrostatesEnlarged(rules.enlargeMicrostates);
    globe.setBordersVisible(rules.showBorders);
    active = activeWorld(data, rules.enlargeMicrostates);
  };
  applyLevel();

  const codes = active.countries.filter((c) => c.playable).map((c) => c.code);
  const names = new Map<string, string>(
    activeWorld(data, true).countries.map((c) => [c.code, c.name]),
  );
  const TOTAL = codes.length;

  const pins = createPins(globe);
  const hud = createHud({ onRestart: () => restart() });
  const startScreen = createStartScreen({
    level,
    bestTexts: {
      easy: bestText('easy'),
      medium: bestText('medium'),
      hard: bestText('hard'),
    },
    onChooseLevel: chooseLevel,
    onStart: start,
  });
  const endScreen = createEndScreen({
    onPlayAgain: () => restart(),
    shareUrl: () => {
      const url = new URL(location.href);
      url.search = '';
      url.searchParams.set('seed', seed);
      url.searchParams.set('level', level);
      return url.toString();
    },
  });

  function bestText(forLevel: Level): string | null {
    const best = loadBest(forLevel);
    return best ? formatTime(best.totalMs) : null;
  }

  let run: RunState | null = null;
  let recorder = createRecorder();

  const showFlag = (code: string | null): void => {
    pins.setCurrent(code, rules.showPieceName && code ? names.get(code) : undefined);
  };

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

  let timer: ReturnType<typeof setInterval> | undefined;
  const tick = (): void => {
    if (!run) return;
    hud.setTimer(formatTime(elapsedMs(run, performance.now())));
  };

  // 3-2-1 before every run: no flag, no clock and no commits until it ends. The test
  // build may shorten it.
  const testCountMs =
    import.meta.env.DEV || import.meta.env.MODE === 'test'
      ? (window as { __terrapinCountMs?: number }).__terrapinCountMs
      : undefined;
  const COUNT_MS = testCountMs ?? 700;
  let countTimer: ReturnType<typeof setTimeout> | undefined;

  function countIn(n: number): void {
    if (n === 0 || COUNT_MS === 0) {
      hud.setCountdown('');
      go();
      return;
    }
    hud.setCountdown(String(n));
    countTimer = setTimeout(() => countIn(n - 1), COUNT_MS);
  }

  function start(): void {
    if (started > 0) seed = randomSeed(); // every new run shuffles a new order
    started += 1;
    writeUrl();
    startScreen.hide();
    endScreen.hide();
    hud.show();
    clearTimeout(countTimer);
    clearInterval(timer);
    run = null;
    showFlag(null);
    hud.setTimer(formatTime(0));
    hud.setCount(0, TOTAL);
    app.focus({ preventScroll: true });
    countIn(3);
  }

  function go(): void {
    run = startRun(codes, seed, performance.now());
    recorder = createRecorder();
    showFlag(run.order[run.index]);
    tick();
    timer = setInterval(tick, 100);
  }

  function restart(): void {
    globe.reset(); // clears fills; pins clear themselves through the globe's onReset
    start();
  }

  function chooseLevel(next: Level): void {
    level = next;
    rules = RULES[level];
    applyLevel();
    writeUrl();
    startScreen.setBestText(level, bestText(level));
  }

  // A shared link's seed stays in the address bar only until its run starts; after that
  // a reload must shuffle anew. Seeds otherwise appear only in share links.
  function writeUrl(): void {
    const query = new URLSearchParams({ level });
    if (started === 0 && params.seed !== null) query.set('seed', params.seed);
    history.replaceState(null, '', `?${query}`);
  }

  function finish(): void {
    clearInterval(timer);
    tick();
    hud.setCount(TOTAL, TOTAL);
    const replay = recorder.finish(seed, level, run!.finishedMs!);
    const newBest = saveBest(replay);
    showFlag(null);
    endScreen.show({
      level,
      totalMs: run!.finishedMs!,
      misses: run!.misses,
      splits: run!.splits,
      newBest,
    });
  }

  const onCommit = (): void => {
    if (!run || run.finishedMs !== null) return; // a finished run is frozen
    const now = performance.now();
    const view = globe.getView();
    recorder.view(now - run.startedAt, view);
    const hit = countryAt(active, [view.lon, view.lat]);
    const hitCode = hit?.code ?? null;
    const { state, correct } = commit(run, hitCode, rules, now);
    run = state;
    recorder.commit(now - run.startedAt, hitCode);
    if (correct) {
      const code = run.order[run.index - 1];
      pins.plant(code, [view.lon, view.lat]);
      globe.fillCountry(code);
      if (run.finishedMs !== null) {
        finish();
      } else {
        showFlag(run.order[run.index]);
        hud.setCount(run.index, TOTAL);
      }
    } else {
      pins.bounce();
      hud.flash(hit ? `Miss: ${hit.name} (+2 s)` : 'Miss: ocean (+2 s)');
    }
    requestRender();
  };

  attachControls(
    app,
    () => globe.getView(),
    (v) => {
      globe.setView(v);
      // every camera change during a run is recorded (rate-limited), not just commits,
      // so a replay has the run's whole camera movement
      if (run && run.finishedMs === null) recorder.view(performance.now() - run.startedAt, v);
      requestRender();
    },
    onCommit,
  );
  window.addEventListener('resize', requestRender);

  // test/dev-build hook; never present in production builds
  if (import.meta.env.DEV || import.meta.env.MODE === 'test') {
    (window as unknown as Record<string, unknown>).__terrapin = {
      setView: (v: View): void => {
        globe.setView(v);
        requestRender();
      },
      view: (): View => globe.getView(),
      snapshot: (): string => globe.snapshot(),
      stats: (): Record<string, unknown> => globe.stats(),
      state: (): Record<string, unknown> => ({
        seed,
        level,
        index: run ? run.index : -1,
        misses: run ? run.misses : 0,
        penaltyMs: run ? run.penaltyMs : 0,
        finishedMs: run ? run.finishedMs : null,
        borders: rules.showBorders,
        enlarged: rules.enlargeMicrostates,
        recordedViews: recorder.size().views,
      }),
    };
  }

  globe.render();
  pins.update();
  void globe.ready.then(() => {
    globe.render();
    pins.update();
    document.querySelector('#loader')?.remove();
  });
}

main().catch((error: unknown) => {
  console.error(error);
  const loader = document.querySelector('#loader');
  loader?.classList.add('failed');
  const text = loader?.querySelector('span');
  if (text) text.textContent = 'Could not load. Check your connection and reload.';
});
