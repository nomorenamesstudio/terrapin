// The Zen mode, loaded on demand: its own cork globe, paint state, progress, sound and
// UI. Speedrun never imports this module, its textures or any of its code.
import { activeCodes, hostOf, mergedWith } from '../worldview';
import type { CrimeaChoice, ExtraCode } from '../worldview';
import { countryAt, regionWorld } from '../data/hitTest';
import { countryName, t } from '../i18n';
import { attachControls } from '../globe/controls';
import { createPins } from '../globe/pins';
import { setupStep, showTimings } from '../globe/progress';
import { createLabels, labelAnchor } from '../globe/labels';
import { setDebugSkip } from '../ui/debug';
import { REGION_START, type Region } from '../regions';
import { saveZenMuted, type ZenLevel } from '../settings';
import type { LonLat, View, WorldData } from '../types';
import type { PreparedGeometry } from '../globe/prepare';
import { createZenGlobe, type ZenGlobe } from './globe';
import {
  clearZenProgress,
  loadZenProgress,
  saveZenProgress,
  type ZenProgress,
} from './progress';
import { nextFlag, placeFlag, startZenRun, zenFinished, type ZenRun } from './run';
import { createZenSound } from './sound';
import { createZenUi } from './ui';
import './zen.css';

const randomSeed = (): string =>
  (Date.now().toString(36) + Math.random().toString(36).slice(2, 8)).slice(0, 16);

const testing = (): boolean =>
  import.meta.env.DEV || import.meta.env.MODE === 'test';

export type ZenSessionOptions = {
  data: WorldData;
  geometry: PreparedGeometry;
  region: Region;
  level: ZenLevel;
  extras: ExtraCode[];
  crimea: CrimeaChoice;
  muted: boolean;
  onExit(): void;
};

export type ZenSession = { dispose(): void };

let sessions = 0;

export async function createZenSession(opts: ZenSessionOptions): Promise<ZenSession> {
  const { data, geometry, region, level, extras, crimea } = opts;
  const codes = activeCodes(region, extras);
  const active = regionWorld(data, new Set(codes), true, crimea);
  const names = new Map(
    data.countries.map((country) => [country.code, countryName(country.code, country.name)]),
  );

  const root = document.createElement('div');
  root.id = 'zen-root';
  root.tabIndex = 0;
  root.setAttribute('role', 'main');
  root.setAttribute('aria-label', t('zen.label'));
  root.innerHTML = `<canvas id="zen-globe" aria-hidden="true"></canvas><div id="zen-dot" aria-hidden="true"></div><p class="sr-only">${t('zen.instructions')}</p>`;
  document.body.append(root);
  const canvas = root.querySelector<HTMLCanvasElement>('#zen-globe')!;

  let globe: ZenGlobe | null = null;
  let sound: ReturnType<typeof createZenSound> | null = null;
  let ui: ReturnType<typeof createZenUi> | null = null;
  let controls: ReturnType<typeof attachControls> | null = null;
  let muted = opts.muted;
  let closed = false;
  let frame = 0;

  try {
    globe = await createZenGlobe(canvas, active.countries, geometry, {
      crimea,
      vatican: codes.includes('VA'),
    });
    const globeRef = globe;
    const pins = createPins(globeRef, { root, idPrefix: 'zen-' });
    const labels = createLabels(globeRef, root);
    labels.set(level === 'easy' ? active.countries.filter((c) => c.playable) : null);

    const saved = loadZenProgress(region, level, extras);
    let run: ZenRun =
      saved === null
        ? startZenRun(codes, randomSeed())
        : { order: saved.order, placed: saved.placed };

    const persist = (): void => {
      const progress: ZenProgress = {
        v: 1,
        region,
        level,
        extras: [...extras],
        order: [...run.order],
        placed: run.placed.map((placed) => ({ code: placed.code, pin: [...placed.pin] as LonLat })),
      };
      saveZenProgress(progress);
    };
    if (saved === null) persist();

    sound = createZenSound({ muted });
    ui = createZenUi(root, {
      onBack: () => exit(),
      onRestart: () => restart(),
      onMute: () => {
        muted = !muted;
        saveZenMuted(muted);
        sound?.setMuted(muted);
        ui?.setMuted(muted);
      },
    });
    ui.setMuted(muted);

    const showName = level !== 'hard';
    const setFlag = (): void => {
      const code = nextFlag(run);
      pins.setCurrent(code, showName && code ? names.get(code) : undefined);
    };
    const requestRender = (): void => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        globeRef.render();
        pins.update();
        labels.update();
      });
    };

    const commit = (): void => {
      const view = globeRef.getView();
      const hit = countryAt(active, [view.lon, view.lat]);
      const expected = nextFlag(run);
      if (expected === null) return;
      if (hit && hostOf(hit.code, extras) === expected) {
        const pin: LonLat = [view.lon, view.lat];
        const placed = placeFlag(run, expected, pin);
        if (placed === null) return;
        run = placed;
        for (const c of mergedWith(expected, extras)) globeRef.paint(c, pin);
        pins.plant(expected, pin, true);
        sound?.correct(run.placed.length, run.order.length);
        persist();
        ui?.setCount(run.placed.length, run.order.length);
        if (zenFinished(run)) {
          setDebugSkip(null);
          pins.setCurrent(null);
          ui?.showEnd(run.order.length);
        } else {
          setFlag();
        }
      } else {
        pins.lift();
        ui?.flash(
          hit
            ? t('zen.thatIs', {
                name: names.get(hostOf(hit.code, extras)) ?? countryName(hit.code, hit.name),
              })
            : t('zen.thatIsSea'),
        );
      }
      requestRender();
    };

    await setupStep('session');
    globeRef.setView(REGION_START[region]);
    globeRef.render();
    pins.update();
    labels.update();
    for (const placed of run.placed) {
      for (const c of mergedWith(placed.code, extras)) globeRef.paint(c, placed.pin);
      pins.plant(placed.code, placed.pin);
    }
    if (run.placed.length > 0) globeRef.finishPaint();
    pins.update();
    labels.update();

    controls = attachControls(
      root,
      () => globeRef.getView(),
      (view: View) => {
        globeRef.setView(view);
        requestRender();
      },
      commit,
    );

    ui.setCount(run.placed.length, run.order.length);
    if (zenFinished(run)) {
      pins.setCurrent(null);
      ui.showEnd(run.order.length);
    } else {
      setFlag();
    }
    requestRender();
    // Debug (`?debug`): place every remaining flag at its country's centre and finish.
    const skip = (): void => {
      for (const code of run.order.filter((c) => !run.placed.some((p) => p.code === c))) {
        const country = active.countries.find((c) => c.code === code)!;
        const pin = labelAnchor(country).at;
        run = placeFlag(run, code, pin) ?? run;
        for (const c of mergedWith(code, extras)) globeRef.paint(c, pin);
        pins.plant(code, pin);
      }
      globeRef.finishPaint();
      persist();
      ui?.setCount(run.placed.length, run.order.length);
      pins.setCurrent(null);
      ui?.showEnd(run.order.length);
      setDebugSkip(null);
      requestRender();
    };
    if (!zenFinished(run)) setDebugSkip(skip);
    // The loading screen stays until the flags on screen are baked: no empty pins.
    await setupStep('first frame');
    await pins.ready([...run.placed.map((p) => p.code), ...run.order.filter((c) => !run.placed.some((p) => p.code === c)).slice(0, 3)]);

    const unlock = (): void => {
      void sound?.unlock();
    };
    root.addEventListener('pointerdown', unlock, { once: true });
    root.addEventListener('keydown', unlock, { once: true });

    const restart = (): void => {
      clearZenProgress(region, level, extras);
      run = startZenRun(codes, randomSeed());
      persist();
      globeRef.reset();
      pins.clear();
      ui?.hideEnd();
      ui?.setCount(0, run.order.length);
      globeRef.setView(REGION_START[region]);
      globeRef.render();
      pins.update();
      labels.update();
      setFlag();
      setDebugSkip(skip);
      root.focus({ preventScroll: true });
      requestRender();
    };

    const exit = (): void => {
      session.dispose();
      opts.onExit();
    };

    const session: ZenSession = {
      dispose(): void {
        setDebugSkip(null);
        if (closed) return;
        closed = true;
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        root.removeEventListener('pointerdown', unlock);
        root.removeEventListener('keydown', unlock);
        controls?.detach();
        sound?.dispose();
        ui?.dispose();
        pins.clear();
        labels.set(null);
        globeRef.dispose();
        root.remove();
        sessions = Math.max(0, sessions - 1);
        if (testing()) {
          const w = window as unknown as Record<string, unknown>;
          w.__zenSessions = sessions;
          delete w.__zen;
        }
      },
    };
    sessions += 1;
    if (testing()) {
      const w = window as unknown as Record<string, unknown>;
      w.__zenSessions = sessions;
      w.__zen = {
        state: () => ({
          region,
          level,
          extras: [...extras],
          crimea,
          order: [...run.order],
          total: codes.length,
          index: run.placed.length,
          next: nextFlag(run),
          finished: zenFinished(run),
          planted: pins.count(),
          painted: globeRef.painted(),
          muted,
        }),
        setView: (view: View): void => {
          globeRef.setView(view);
          requestRender();
        },
        view: (): View => globeRef.getView(),
        stats: () => globeRef.stats(),
        project: (p: LonLat) => globeRef.project(p),
        paint: (code: string, pin: LonLat): void => globeRef.paint(code, pin),
        holdPaint: (ageMs: number): void => globeRef.holdPaint(ageMs),
        idGrid: (
          cols: number,
          rows: number,
          box?: { x: number; y: number; w: number; h: number },
        ): number[] => globeRef.idGrid(cols, rows, box),
      };
    }

    await setupStep('flags');
    showTimings();
    root.focus({ preventScroll: true });
    return session;
  } catch (error) {
    if (frame) cancelAnimationFrame(frame);
    controls?.detach();
    sound?.dispose();
    ui?.dispose();
    globe?.dispose();
    root.remove();
    throw error;
  }
}
