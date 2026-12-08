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
import '@fontsource/alegreya-sans/500.css';
import '@fontsource/alegreya-sans/800.css';
import './style.css';

async function main(): Promise<void> {
  const app = document.querySelector<HTMLElement>('#app')!;
  const canvas = document.querySelector<HTMLCanvasElement>('#globe')!;
  const data = (await (await fetch('./data/europe.json')).json()) as WorldData;

  let { seed, level } = parseParams(location.search, new Date());
  let rules = RULES[level];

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
  const hud = createHud({ onRestart: () => restart(), onNewOrder: () => newOrder() });
  const startScreen = createStartScreen({
    seed,
    level,
    bestTexts: {
      easy: bestText('easy'),
      normal: bestText('normal'),
      hard: bestText('hard'),
    },
    onChooseLevel: chooseLevel,
    onStart: start,
  });
  const endScreen = createEndScreen({ onRestart: () => restart(), onNewOrder: () => newOrder() });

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

  function start(): void {
    startScreen.hide();
    endScreen.hide();
    hud.show();
    run = startRun(codes, seed, performance.now());
    recorder = createRecorder();
    showFlag(run.order[run.index]);
    hud.setFlagsLeft(TOTAL - run.index);
    hud.setLastSplit('');
    tick();
    clearInterval(timer);
    timer = setInterval(tick, 100);
    app.focus({ preventScroll: true });
  }

  function restart(): void {
    globe.reset(); // clears fills; pins clear themselves through the globe's onReset
    start();
  }

  function newOrder(): void {
    seed = Math.random().toString(36).slice(2, 10);
    writeUrl();
    globe.reset();
    start();
  }

  function chooseLevel(next: Level): void {
    level = next;
    rules = RULES[level];
    applyLevel();
    writeUrl();
    startScreen.setBestText(level, bestText(level));
  }

  function writeUrl(): void {
    history.replaceState(null, '', `?seed=${encodeURIComponent(seed)}&level=${level}`);
  }

  function finish(): void {
    clearInterval(timer);
    tick();
    hud.setFlagsLeft(0);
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
        hud.setFlagsLeft(TOTAL - run.index);
        if (run.splits.length > 0) {
          const last = run.splits[run.splits.length - 1];
          const at = (run.splits.length - 1) * 10 + 10;
          hud.setLastSplit(`${at} flags ${formatTime(last)}`);
        }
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
  void globe.ready.then(requestRender);
}

void main();
