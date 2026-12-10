import { countryAt, regionWorld } from './data/hitTest';
import { loadWorld } from './data/loadWorld';
import { attachControls } from './globe/controls';
import { createPins, pinImage } from './globe/pins';
import { PRACTICE_RULES, RULES, parseParams } from './game/rules';
import { closeLoader, createLoading, preloadLoading } from './ui/loading';
import { createLabels, labelAnchor } from './globe/labels';
import { setDebugSkip } from './ui/debug';
import './globe/progress'; // loaded up front so it reads ?timing before the URL is rewritten
import { commit, elapsedMs, formatTime, startRun } from './game/run';
import type { RunState } from './game/run';
import { correctMarks, createRecorder, replayDurationMs, viewAt } from './game/replay';
import type { Replay } from './game/replay';
import { loadBest, loadRegion, saveBest, saveRegion } from './game/storage';
import { recordRunFinished, recordRunStarted, resetStats } from './game/stats';
import {
  loadCrimeaChoice,
  loadExtras,
  loadGlobeStyle,
  loadCardLook,
  loadHints,
  saveCardLook,
  loadReticle,
  saveReticle,
  loadModeChoice,
  loadThemeChoice,
  loadZenMuted,
  resolveTheme,
  saveCrimeaChoice,
  saveExtras,
  saveGlobeStyle,
  saveHints,
  saveModeChoice,
  saveThemeChoice,
} from './settings';
import type { GlobeStyle, ModeChoice, ThemeChoice, ZenLevel } from './settings';
import type { ZenSession } from './zen/play';
import type { Country, Level, View } from './types';
import { REGION_LABEL, REGION_START } from './regions';
import type { Region } from './regions';
import {
  activeCodes,
  extrasParam,
  hostOf,
  mergedWith,
  type CrimeaChoice,
  type ExtraCode,
} from './worldview';
import { createHud } from './ui/hud';
import { loadZenProgress, migrateZenProgress } from './zen/progress';
import { createEndScreen, createStartScreen } from './ui/screens';
import { createSettingsScreen } from './ui/settings';
import { createStatsScreen } from './ui/stats';
import { buildCard } from './ui/share';
import { createGlobe } from './globe/scene';
import '@fontsource/fraunces/latin-800.css';
import '@fontsource/figtree/latin-500.css';
import '@fontsource/figtree/latin-600.css';
import '@fontsource/figtree/latin-800.css';
import './style.css';

// After a new build is deployed, a page loaded earlier asks for code files that no longer
// exist. Reload once to get the new build instead of failing; never loop.
function reloadForNewBuild(error: unknown): boolean {
  const stale = /dynamically imported module|Importing a module script failed|error loading dynamically/i.test(
    String((error as Error | undefined)?.message ?? error),
  );
  try {
    if (!stale || sessionStorage.getItem('terrapin.reloaded')) return false;
    sessionStorage.setItem('terrapin.reloaded', '1');
  } catch {
    return false;
  }
  location.reload();
  return true;
}
addEventListener('vite:preloadError', (e) => {
  if (reloadForNewBuild(new Error('error loading dynamically imported module'))) e.preventDefault();
});

const randomSeed = (): string =>
  (Date.now().toString(36) + Math.random().toString(36).slice(2, 8)).slice(0, 16);

async function main(): Promise<void> {
  // The focus ring is for keyboard users: after a tap or click, a restored focus stays invisible.
  const inputKind = (kind: string) => () => (document.documentElement.dataset.input = kind);
  addEventListener('pointerdown', inputKind('pointer'), true);
  addEventListener('keydown', inputKind('key'), true);
  const app = document.querySelector<HTMLElement>('#app')!;
  const canvas = document.querySelector<HTMLCanvasElement>('#globe')!;
  const { data, geometry } = await loadWorld(
    new URL('data/world.json', document.baseURI).href,
  );
  migrateZenProgress();

  const params = parseParams(location.search);
  // A share link is always a Speedrun: the remembered mode never changes what a
  // shared seed opens, and the link itself carries no mode.
  let mode: ModeChoice = params.seed !== null ? 'speedrun' : loadModeChoice();
  let zenLevel: ZenLevel = 'easy';
  let level = params.level;
  let region: Region = params.region ?? loadRegion() ?? 'europe';
  let extras: ExtraCode[] = params.extras ?? loadExtras();
  let crimea: CrimeaChoice = loadCrimeaChoice();
  let rules = RULES[level];
  let globeStyle = loadGlobeStyle();
  let cardLook = loadCardLook(globeStyle);
  let hintsOn = loadHints();
  let hintCode: string | null = null;
  let flagShownAt = 0;
  let hintTimer: ReturnType<typeof setTimeout> | undefined;
  let blinkTimer: ReturnType<typeof setInterval> | undefined;
  let blinkOn = false;
  let debugRun = false; // finished by the debug button: never saved
  let practiceRun = false; // Practice: names on the map, no clock, nothing saved
  let seed = params.seed ?? randomSeed(); // a URL seed seeds the first run only
  let started = 0;

  const globe = createGlobe(canvas, data, geometry);
  // Theme and globe style are applied before the first rendered frame; the inline loader
  // script already set the page's theme so there is no flash of the wrong one.
  let themeChoice = loadThemeChoice();
  let styleBusy = false;
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
  const applyTheme = (): void => {
    const resolved = resolveTheme(themeChoice, systemDark.matches);
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.colorScheme = resolved;
    globe.setTheme(resolved);
  };
  applyTheme();
  const initialStyleReady = globe.setGlobeStyle(globeStyle);
  // One source of truth for shapes: the same region set feeds drawing and judging.
  let codes = activeCodes(region, extras);
  let TOTAL = codes.length;
  let active: { countries: Country[] } = regionWorld(
    data,
    new Set(codes),
    rules.enlargeMicrostates,
    crimea,
  );
  const applyPlay = (): void => {
    active = regionWorld(data, new Set(codes), rules.enlargeMicrostates, crimea);
    // a switched-off extra is drawn as part of its host, not as grey land
    globe.setPlayable(new Set(codes.flatMap((c) => mergedWith(c, extras))));
  };
  const applyLevel = (): void => {
    globe.setMicrostatesEnlarged(rules.enlargeMicrostates);
    globe.setBordersVisible(rules.showBorders);
    applyPlay();
  };
  globe.setCrimea(crimea);
  applyLevel();
  globe.setStartView(REGION_START[region]);

  const names = new Map<string, string>(data.countries.map((c) => [c.code, c.name]));

  const pins = createPins(globe);
  const labels = createLabels(globe);
  const overlay = (): void => {
    pins.update();
    labels.update();
  };
  const hud = createHud({
    onBack: () => {
      if (playing) leave();
      else askLeave();
    },
    onRestart: () => restart(),
    onStop: () => stopPlayback(),
    onLeave: () => leave(),
    onHints: (on) => {
      hintsOn = on;
      saveHints(on);
      if (on) armHint(hintCode, Math.max(0, 10000 - (performance.now() - flagShownAt)));
      else stopHint();
    },
  });
  const startScreen = createStartScreen({
    mode,
    level,
    zenLevel,
    region,
    bestText: (r, l) => {
      const best = loadBest(r, l, extras);
      return best ? formatTime(best.totalMs) : null;
    },
    countFor: (r) => activeCodes(r, extras).length,
    zenSaved: (r, l) => loadZenProgress(r, l, extras) !== null,
    onChooseMode: (next) => {
      if (next === 'zen') preloadLoading();
      mode = next;
      saveModeChoice(next);
      startScreen.refresh();
    },
    onChooseLevel: chooseLevel,
    onChooseZenLevel: (next) => {
      zenLevel = next;
      startScreen.refresh();
    },
    onChooseRegion: chooseRegion,
    onStart: () => {
      if (mode === 'zen') void startZen();
      else start();
    },
    onOpenSettings: openSettings,
    onOpenStats: openStats,
  });

  function openSettings(): void {
    preloadLoading(); // Cork's first switch shows the same loading screen
    settings.open();
  }

  function openStats(): void {
    stats.open(region, level);
  }

  async function applyGlobeStyle(style: GlobeStyle): Promise<void> {
    if (styleBusy) return;
    styleBusy = true;
    const loading =
      style === 'cork'
        ? createLoading('cork-loading', 'Preparing the cork globe', 'Preparing the cork globe\u2026')
        : null;
    try {
      const ok = await globe.setGlobeStyle(style);
      if (ok) {
        globeStyle = style;
        saveGlobeStyle(style);
      } else {
        // Cork is the only style that can fail to load: fall back to Atlas, remember
        // what is actually on screen, and say so in both places it can be seen.
        globeStyle = 'atlas';
        saveGlobeStyle('atlas');
        settings.setStyle('atlas', 'Cork could not load. Atlas is showing.');
        startScreen.notice('Cork could not load. Atlas is showing.');
      }
    } finally {
      loading?.remove();
      styleBusy = false;
    }
    requestRender();
  }

  const applyReticle = (r: string): void => {
    document.documentElement.dataset.reticle = r;
  };
  applyReticle(loadReticle());
  const settings = createSettingsScreen({
    reticle: loadReticle(),
    onReticle: (r) => {
      saveReticle(r);
      applyReticle(r);
    },
    theme: themeChoice,
    style: globeStyle,
    extras,
    crimea,
    onTheme: (choice: ThemeChoice) => {
      themeChoice = choice;
      saveThemeChoice(choice);
      applyTheme();
      requestRender();
    },
    onStyle: (style: GlobeStyle) => {
      void applyGlobeStyle(style);
    },
    onExtras: (next: ExtraCode[]) => {
      extras = next;
      saveExtras(next);
      refreshWorldView();
    },
    onCrimea: (choice: CrimeaChoice) => {
      crimea = choice;
      saveCrimeaChoice(choice);
      globe.setCrimea(choice);
      applyLevel();
      requestRender();
    },
  });

  const stats = createStatsScreen({
    best: (r, l) => {
      const best = loadBest(r, l, extras);
      return best ? best.totalMs : null;
    },
    extras: () => extras,
    onReset: () => {
      resetStats();
      startScreen.refresh(); // the start footer's best time is cleared too
    },
  });

  // The run that just ended: its replay feeds both playback and the share card.
  let lastReplay: Replay | null = null;
  let lastOrder: string[] = [];
  let lastStats: {
    level: Level;
    total: number;
    totalMs: number;
    misses: number;
    splits: number[];
    newBest: boolean;
  } | null = null;
  let shareFile: File | null = null;
  let sharePending: Promise<File | null> = Promise.resolve(null);
  let shareGen = 0;

  const endScreen = createEndScreen({
    onPlayAgain: () => restart(),
    onWatchReplay: () => beginPlayback(),
    onMenu: () => leave(),
    shareUrl: () => {
      const url = new URL(location.href);
      url.search = '';
      url.searchParams.set('seed', seed);
      url.searchParams.set('level', level);
      url.searchParams.set('region', region);
      url.searchParams.set('extras', extrasParam(extras));
      return url.toString();
    },
    shareFile: () => shareFile,
    prepareShare: () => sharePending,
    look: () => cardLook,
    onLook: (next) => {
      cardLook = next;
      saveCardLook(next);
      prepareShareCard();
    },
    shareText: () => {
      if (!lastStats) return 'Terrapin';
      const label =
        lastStats.level === 'medium' ? 'Medium' : lastStats.level === 'hard' ? 'Hard' : 'Easy';
      return `Terrapin ${formatTime(lastStats.totalMs)} on ${REGION_LABEL[region]}, ${label}`;
    },
  });

  let run: RunState | null = null;
  let recorder = createRecorder();
  let zenSession: ZenSession | null = null;
  let zenStarting = false;

  // Replay playback: a real-time walk through the recorded views and commits. The
  // player's input is ignored throughout; no best, seed or URL is touched.
  let playing = false;
  let playbackFrame = 0;
  let playbackStart = 0;
  let playbackCommit = 0;
  let playbackIndex = 0;
  let playbackPenalty = 0;

  // Practice hint: after 10 s on one flag the target country blinks (fill on, off, on...).
  const stopHint = (): void => {
    clearTimeout(hintTimer);
    clearInterval(blinkTimer);
    if (blinkOn && hintCode) for (const c of mergedWith(hintCode, extras)) globe.clearFill(c);
    blinkOn = false;
  };
  const armHint = (code: string | null, delay: number): void => {
    stopHint();
    hintCode = code;
    if (!practiceRun || !hintsOn || !code) return;
    hintTimer = setTimeout(() => {
      blinkTimer = setInterval(() => {
        blinkOn = !blinkOn;
        for (const c of mergedWith(code, extras)) {
          if (blinkOn) globe.fillCountry(c);
          else globe.clearFill(c);
        }
        requestRender();
      }, 600);
    }, delay);
  };

  const showFlag = (code: string | null): void => {
    flagShownAt = performance.now();
    if (run) pins.preload(run.order.slice(run.index, run.index + 4));
    armHint(code, 10000);
    pins.setCurrent(code, (rules.showPieceName || practiceRun) && code ? names.get(code) : undefined);
  };

  // At most one render per animation frame, however many input events arrive.
  let frame = 0;
  const requestRender = (): void => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      globe.render();
      overlay();
    });
  };

  // System theme follows the OS live; an explicit Light or Dark ignores it.
  systemDark.addEventListener('change', () => {
    if (themeChoice !== 'system') return;
    applyTheme();
    requestRender();
  });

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
    settleRegion();
    haltPlayback(); // a new run never inherits the replay's frame callback
    if (started > 0) seed = randomSeed(); // every new run shuffles a new order
    started += 1;
    debugRun = false;
    practiceRun = mode === 'practice';
    rules = practiceRun ? PRACTICE_RULES : RULES[level];
    applyLevel();
    hud.setPractice(practiceRun, hintsOn);
    labels.set(practiceRun ? active.countries.filter((c) => c.playable) : null);
    writeUrl();
    startScreen.hide();
    endScreen.hide();
    hud.show();
    hud.setPlayback(false);
    clearTimeout(countTimer);
    clearInterval(timer);
    run = null;
    shareGen += 1; // a card still rendering belongs to the previous run
    cardLook = { ...cardLook, style: globeStyle }; // the card starts as the live globe
    shareFile = null;
    sharePending = Promise.resolve(null);
    lastReplay = null;
    lastOrder = [];
    lastStats = null;
    showFlag(null);
    hud.setTimer(formatTime(0));
    hud.setCount(0, TOTAL);
    app.focus({ preventScroll: true });
    countIn(3);
  }

  function go(): void {
    run = startRun(codes, seed, performance.now());
    if (!practiceRun) recordRunStarted(extras);
    recorder = createRecorder();
    recorder.view(0, globe.getView()); // playback starts exactly where the run did
    showFlag(run.order[run.index]);
    tick();
    timer = setInterval(tick, 100);
    setDebugSkip(skipToEnd);
  }

  // Debug: place every remaining flag at its country's centre, then finish as usual.
  function skipToEnd(): void {
    if (!run || run.finishedMs !== null || playing) return;
    debugRun = true;
    const zoom = globe.getView().zoom;
    let t = performance.now() - run.startedAt;
    for (const code of run.order.slice(run.index)) {
      const country = active.countries.find((c) => c.code === code)!;
      const [lon, lat] = labelAnchor(country).at;
      recorder.view(t, { lon, lat, zoom });
      run = commit(run, code, rules, run.startedAt + t).state;
      recorder.commit(t, code);
      pins.plant(code, [lon, lat]);
      for (const c of mergedWith(code, extras)) globe.fillCountry(c);
      t += 40;
    }
    setDebugSkip(null);
    if (practiceRun) finishPractice();
    else finish();
    requestRender();
  }

  function restart(): void {
    globe.reset(); // clears fills; pins clear themselves through the globe's onReset
    start();
  }

  // Opening the confirmation stops a released drag's glide, so the globe cannot
  // keep turning (and recording) underneath the modal.
  function askLeave(): void {
    controls.stopGlide();
    hud.confirmLeave();
  }

  // Back to the menu without finishing: the run is discarded, never saved. A run
  // that already appeared stays in the started count, but gets no history entry.
  function leave(): void {
    setDebugSkip(null);
    settleRegion();
    clearTimeout(countTimer);
    clearInterval(timer);
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    controls.stopGlide();
    haltPlayback();
    run = null;
    recorder = createRecorder();
    if (practiceRun) {
      practiceRun = false;
      rules = RULES[level];
      applyLevel();
      hud.setPractice(false);
      labels.set(null);
    }
    hud.hide();
    hud.setCountdown('');
    hud.setPlayback(false);
    showFlag(null);
    shareGen += 1; // a card still rendering belongs to the discarded run
    shareFile = null;
    sharePending = Promise.resolve(null);
    lastReplay = null;
    lastOrder = [];
    lastStats = null;
    endScreen.hide();
    globe.setStartView(REGION_START[region]);
    globe.reset(); // clears fills, planted flags and restores the start view
    globe.render();
    overlay();
    startScreen.refresh();
    startScreen.show();
    document.querySelector<HTMLElement>('#btn-start')?.focus();
  }

  async function startZen(): Promise<void> {
    if (zenStarting || zenSession) return;
    zenStarting = true;
    startScreen.notice(null);
    startScreen.hide();
    app.inert = true;
    const loading = createLoading('zen-loading', 'Preparing Zen', 'Preparing the cork globe\u2026');
    try {
      const { createZenSession } = await import('./zen/play');
      const session = await createZenSession({
        data,
        geometry,
        region,
        level: zenLevel,
        extras,
        crimea,
        muted: loadZenMuted(),
        onExit: exitZen,
      });
      zenSession = session;
      loading.remove();
    } catch (error) {
      console.error(error);
      if (reloadForNewBuild(error)) return;
      loading.remove();
      zenSession = null;
      app.inert = false;
      startScreen.show();
      startScreen.refresh();
      startScreen.notice('Zen could not load. Timed is ready.');
      document.querySelector<HTMLElement>('#btn-start')?.focus();
    } finally {
      zenStarting = false;
    }
  }

  // The Zen session has already disposed its WebGL context, sound and listeners.
  function exitZen(): void {
    zenSession = null;
    app.inert = false;
    startScreen.refresh();
    startScreen.show();
    document.querySelector<HTMLElement>('#btn-start')?.focus();
  }

  function chooseLevel(next: Level): void {
    level = next;
    rules = RULES[level];
    applyLevel();
    writeUrl();
  }

  // The extras set changes playable land, counts, bests and stats without a reload.
  function refreshWorldView(): void {
    codes = activeCodes(region, extras);
    TOTAL = codes.length;
    applyLevel();
    startScreen.refresh();
    writeUrl();
    requestRender();
  }

  // Switching region turns the globe there instead of jumping. The new start view is
  // committed when the turn ends (or at once if a run starts first).
  let regionFly = 0;
  function settleRegion(): void {
    if (!regionFly) return;
    cancelAnimationFrame(regionFly);
    regionFly = 0;
    globe.setStartView(REGION_START[region]);
  }
  function flyToRegion(): void {
    cancelAnimationFrame(regionFly);
    const to = REGION_START[region];
    const from = globe.getView();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      regionFly = 0;
      globe.setStartView(to);
      return;
    }
    const dLon = ((to.lon - from.lon + 540) % 360) - 180; // the short way round
    const t0 = performance.now();
    const step = (now: number): void => {
      const k = Math.min(1, (now - t0) / 800);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      globe.setView({
        lon: from.lon + dLon * e,
        lat: from.lat + (to.lat - from.lat) * e,
        zoom: from.zoom + (to.zoom - from.zoom) * e,
      });
      requestRender();
      if (k < 1) regionFly = requestAnimationFrame(step);
      else settleRegion();
    };
    regionFly = requestAnimationFrame(step);
  }

  function chooseRegion(next: Region): void {
    saveRegion(next); // the menu choice is remembered even when it is already selected
    if (next === region) {
      writeUrl();
      return;
    }
    region = next;
    codes = activeCodes(region, extras);
    TOTAL = codes.length;
    applyLevel();
    flyToRegion();
    writeUrl();
    requestRender();
  }

  // A shared link's seed stays in the address bar only until its run starts; after that
  // a reload must shuffle anew. Seeds otherwise appear only in share links.
  function writeUrl(): void {
    const query = new URLSearchParams({
      level,
      region,
      extras: extrasParam(extras),
    });
    if (started === 0 && params.seed !== null) query.set('seed', params.seed);
    history.replaceState(null, '', `?${query}`);
  }

  // Practice ends quietly: no time, no best, no stats, no share card.
  function finishPractice(): void {
    setDebugSkip(null);
    clearInterval(timer);
    hud.setCount(TOTAL, TOTAL);
    showFlag(null);
    tick();
    hud.flash(`All ${TOTAL} flags placed in ${formatTime(run!.finishedMs ?? 0)}`);
    countTimer = setTimeout(leave, 1800);
  }

  function finish(): void {
    setDebugSkip(null);
    clearInterval(timer);
    tick();
    hud.setCount(TOTAL, TOTAL);
    const replay = recorder.finish(seed, level, region, run!.finishedMs!);
    lastReplay = replay;
    lastOrder = [...run!.order];
    lastStats = {
      level,
      total: TOTAL,
      totalMs: run!.finishedMs!,
      misses: run!.misses,
      splits: run!.splits,
      newBest: false,
    };
    if (!debugRun) {
      lastStats.newBest = saveBest(replay, extras);
      recordRunFinished(region, level, lastStats.totalMs, lastStats.misses, extras);
    }
    showFlag(null);
    hud.hide();
    endScreen.show(lastStats);
    prepareShareCard();
  }

  // Build the card now, not in the tap handler: iOS Safari only allows
  // navigator.share directly inside the tap, so nothing may be rendered then.
  function prepareShareCard(): void {
    const replay = lastReplay;
    const stats = lastStats;
    if (!replay || !stats) return;
    const gen = ++shareGen;
    shareFile = null;
    sharePending = (async () => {
      const look = { ...cardLook };
      // A Cork card needs a renderer. When it cannot be had, Atlas draws the card and
      // the dialog is repainted with Atlas selected once this file arrives.
      if (!(await globe.prepareCardStyle(look.style))) look.style = 'atlas';
      if (gen !== shareGen) return null; // a newer card choice superseded this one
      if (look.style !== cardLook.style) cardLook = { ...cardLook, style: look.style };
      return buildCard({
        globe,
        marks: correctMarks(replay, lastOrder),
        pinImage,
        name: (code) => names.get(code) ?? code,
        countries: active.countries,
        totalMs: stats.totalMs,
        level: stats.level,
        region,
        total: stats.total,
        misses: stats.misses,
        seed: replay.seed,
        look,
      });
    })()
      .then((blob) => (blob ? new File([blob], 'terrapin.png', { type: 'image/png' }) : null))
      .catch(() => null)
      .then((file) => {
        if (gen !== shareGen) return null; // a newer run has started
        shareFile = file;
        return file;
      });
  }

  function haltPlayback(): void {
    if (playbackFrame) cancelAnimationFrame(playbackFrame);
    playbackFrame = 0;
    playing = false;
    hud.setPlayback(false);
  }

  function beginPlayback(): void {
    const replay = lastReplay;
    const stats = lastStats;
    if (!replay || !stats || playing) return;
    clearTimeout(countTimer);
    clearInterval(timer);
    playing = true;
    playbackStart = performance.now();
    playbackCommit = 0;
    playbackIndex = 0;
    playbackPenalty = 0;
    endScreen.hide();
    globe.reset();
    globe.setView(viewAt(replay, 0));
    hud.show();
    hud.setPlayback(true);
    hud.setTimer(formatTime(0));
    hud.setCount(0, TOTAL);
    hud.setCountdown('');
    showFlag(lastOrder[0] ?? null);
    overlay();
    globe.render();
    playbackFrame = requestAnimationFrame(playbackStep);
  }

  function playbackStep(): void {
    playbackFrame = 0;
    const replay = lastReplay;
    const stats = lastStats;
    if (!playing || !replay || !stats) return;
    const duration = replayDurationMs(replay);
    const t = Math.min(duration, performance.now() - playbackStart);
    while (playbackCommit < replay.commits.length && replay.commits[playbackCommit][0] <= t) {
      const [at, hit] = replay.commits[playbackCommit];
      playbackCommit += 1;
      const view = viewAt(replay, at);
      if (hit !== null && hit === lastOrder[playbackIndex]) {
        playbackIndex += 1;
        for (const c of mergedWith(hit, extras)) globe.fillCountry(c);
        pins.plant(hit, [view.lon, view.lat]);
        hud.setCount(playbackIndex, TOTAL);
        showFlag(playbackIndex < TOTAL ? lastOrder[playbackIndex] : null);
      } else {
        const penalty = RULES[stats.level].penaltyMs;
        playbackPenalty += penalty;
        const miss = hit ? names.get(hit) ?? hit : 'ocean';
        pins.bounce();
        hud.flash(`Miss: ${miss} (+${penalty / 1000} s)`);
      }
    }
    globe.setView(viewAt(replay, t));
    hud.setTimer(formatTime(Math.min(replay.totalMs, t + playbackPenalty)));
    if (t >= duration) {
      stopPlayback();
      return;
    }
    globe.render();
    overlay();
    playbackFrame = requestAnimationFrame(playbackStep);
  }

  // Stop or the natural end: back to the end screen over the finished globe (every
  // correct commit planted and filled), exactly as the run left it.
  function stopPlayback(): void {
    if (!playing) return;
    haltPlayback();
    if (lastStats) hud.setTimer(formatTime(lastStats.totalMs));
    hud.hide();
    hud.setCountdown('');
    showFlag(null);
    const replay = lastReplay;
    const stats = lastStats;
    if (!replay || !stats) return;
    globe.reset();
    for (const mark of correctMarks(replay, lastOrder)) {
      for (const c of mergedWith(mark.code, extras)) globe.fillCountry(c);
      pins.plant(mark.code, mark.at);
    }
    globe.setView(viewAt(replay, replayDurationMs(replay)));
    globe.render();
    overlay();
    endScreen.show(stats);
  }

  const onCommit = (): void => {
    if (playing) return; // playback owns the camera and the commits
    if (!run || run.finishedMs !== null) return; // a finished run is frozen
    const now = performance.now();
    const view = globe.getView();
    recorder.view(now - run.startedAt, view);
    const hit = countryAt(active, [view.lon, view.lat]);
    const hitCode = hit ? hostOf(hit.code, extras) : null;
    const { state, correct } = commit(run, hitCode, rules, now);
    run = state;
    recorder.commit(now - run.startedAt, hitCode);
    if (correct) {
      const code = run.order[run.index - 1];
      stopHint(); // before the permanent fill
      pins.plant(code, [view.lon, view.lat]);
      for (const c of mergedWith(code, extras)) {
        if (practiceRun) globe.paint(c, [view.lon, view.lat]);
        else globe.fillCountry(c);
      }
      if (run.finishedMs !== null) {
        if (practiceRun) finishPractice();
        else finish();
      } else {
        showFlag(run.order[run.index]);
        hud.setCount(run.index, TOTAL);
      }
    } else {
      pins.bounce();
      hud.flash(`Miss: ${hitCode ? (names.get(hitCode) ?? hitCode) : 'ocean'}${practiceRun ? '' : ' (+2 s)'}`);
    }
    requestRender();
  };

  const controls = attachControls(
    app,
    () => globe.getView(),
    (v) => {
      if (playing) return; // input may not move the replay's camera
      globe.setView(v);
      // every camera change during a run is recorded (rate-limited), not just commits,
      // so a replay has the run's whole camera movement
      if (run && run.finishedMs === null) recorder.view(performance.now() - run.startedAt, v);
      requestRender();
    },
    onCommit,
  );

  // Escape mirrors the Back button during a run (including the count-in). The modal
  // handles its own Escape; on every other screen Escape keeps its behaviour.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || playing || !hud.visible() || hud.leaveOpen()) return;
    e.preventDefault();
    askLeave();
  });
  window.addEventListener('resize', requestRender);

  // test/dev-build hook; never present in production builds
  if (import.meta.env.DEV || import.meta.env.MODE === 'test') {
    (window as unknown as Record<string, unknown>).__terrapin = {
      setView: (v: View): void => {
        if (playing) return;
        globe.setView(v);
        requestRender();
      },
      view: (): View => globe.getView(),
      project: (p: [number, number]) => globe.project(p),
      snapshot: (): string => globe.snapshot(),
      stats: (): Record<string, unknown> => globe.stats(),
      setStyle: (style: GlobeStyle): Promise<boolean> => applyGlobeStyle(style).then(() => globeStyle === style),
      bench: (frames = 30): { frames: number; ms: number; fps: number } => {
        const v = globe.getView();
        const target = document.querySelector<HTMLCanvasElement>(
          globeStyle === 'cork' ? '#globe-cork' : '#globe',
        );
        const gl = target?.getContext('webgl2');
        const pixel = new Uint8Array(4);
        const started = performance.now();
        for (let i = 0; i < frames; i++) {
          globe.setView({ ...v, lon: v.lon + i * 0.15 });
          globe.render();
          if (gl) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        }
        const ms = performance.now() - started;
        globe.setView(v);
        requestRender();
        return { frames, ms, fps: (frames / Math.max(1, ms)) * 1000 };
      },
      state: (): Record<string, unknown> => ({
        seed,
        level,
        region,
        extras: [...extras],
        crimea,
        style: globeStyle,
        theme: document.documentElement.dataset.theme,
        total: TOTAL,
        index: run ? run.index : -1,
        misses: run ? run.misses : 0,
        penaltyMs: run ? run.penaltyMs : 0,
        finishedMs: run ? run.finishedMs : null,
        borders: rules.showBorders,
        enlarged: rules.enlargeMicrostates,
        recordedViews: recorder.size().views,
        playing,
        replayIndex: playbackIndex,
        planted: pins.count(),
        painted: globe.painted(),
        pendingFrame: playing || frame !== 0 || playbackFrame !== 0,
        shareReady: shareFile !== null,
      }),
    };
  }

  // Texture uploads are sliced inside ready; only then draw the first full frame and
  // reveal the (still empty) start screen. A saved Cork style loads here, with the
  // loader still covering the wait; if it fails, Atlas is the shown and saved style.
  await globe.ready;
  if (!(await initialStyleReady)) {
    globeStyle = 'atlas';
    saveGlobeStyle('atlas');
    settings.setStyle('atlas', 'Cork could not load. Atlas is showing.');
    startScreen.notice('Cork could not load. Atlas is showing.');
  }
  globe.render();
  overlay();
  const loader = document.querySelector<HTMLElement>('#loader');
  if (loader) closeLoader(loader);
  if (mode === 'zen') preloadLoading();
  // this build loaded: a later deploy may reload once again
  setTimeout(() => {
    try {
      sessionStorage.removeItem('terrapin.reloaded');
    } catch {
      // storage blocked: the reload guard just stays on
    }
  }, 5000);
}

main().catch((error: unknown) => {
  console.error(error);
  const loader = document.querySelector('#loader');
  loader?.classList.add('failed');
  const text = loader?.querySelector('#loader-message');
  if (text) text.textContent = 'Could not load. Check your connection and reload.';
});
