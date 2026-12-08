// Start and end screens: plain overlays with the game facts on them. All colours and
// sizes come from CSS custom properties; the visual design pass happens after Task 5.
import { formatTime } from '../game/run';
import type { Level } from '../types';

const LEVELS: Level[] = ['easy', 'normal', 'hard'];

export function createStartScreen(opts: {
  seed: string;
  level: Level;
  bestTexts: Record<Level, string | null>;
  onChooseLevel(level: Level): void;
  onStart(): void;
}): { show(): void; hide(): void; setBestText(level: Level, text: string | null): void } {
  const app = document.querySelector<HTMLElement>('#app')!;
  const el = document.createElement('div');
  el.id = 'start-screen';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'start-title');
  el.innerHTML = `
    <div class="panel">
      <h1 id="start-title">Terrapin</h1>
      <div id="start-levels" role="group" aria-label="Difficulty">
        ${LEVELS.map(
          (l) =>
            `<button type="button" data-level="${l}" aria-pressed="${l === opts.level}">${l}</button>`,
        ).join('')}
      </div>
      <p id="start-best"></p>
      <p id="start-seed">Seed: <output></output></p>
      <p class="how">Drag to aim &middot; pinch or scroll to zoom &middot; tap or Space to commit &middot; R restarts</p>
      <button id="btn-start" type="button">
        <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><path d="M4 2l10 6-10 6z" fill="currentColor"/></svg>
        Start
      </button>
    </div>`;
  // the seed comes from the URL: text only, never HTML
  el.querySelector('#start-seed output')!.textContent = opts.seed;
  app.append(el);

  const best = el.querySelector<HTMLElement>('#start-best')!;
  const setBestText = (level: Level, text: string | null): void => {
    best.textContent = text ? `Best (${level}): ${text}` : `No best yet on ${level}`;
  };
  setBestText(opts.level, opts.bestTexts[opts.level]);

  el.querySelector('#start-levels')!.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-level]');
    if (!btn) return;
    const level = (btn as HTMLElement).dataset.level as Level;
    for (const b of el.querySelectorAll('button[data-level]'))
      b.setAttribute('aria-pressed', String(b === btn));
    opts.onChooseLevel(level);
  });
  el.querySelector<HTMLButtonElement>('#btn-start')!.addEventListener('click', () => {
    opts.onStart();
  });

  return {
    show(): void {
      el.hidden = false;
    },
    hide(): void {
      el.hidden = true;
    },
    setBestText,
  };
}

export function createEndScreen(opts: {
  onRestart(): void;
  onNewOrder(): void;
}): {
  show(stats: { level: Level; totalMs: number; misses: number; splits: number[]; newBest: boolean }): void;
  hide(): void;
} {
  const app = document.querySelector<HTMLElement>('#app')!;
  const el = document.createElement('div');
  el.id = 'end-screen';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'end-title');
  el.innerHTML = `
    <div class="panel">
      <h1 id="end-title">Done!</h1>
      <p id="end-time"></p>
      <p id="end-misses"></p>
      <ol id="end-splits"></ol>
      <p id="end-best" hidden>New best!</p>
      <div id="end-buttons">
        <button id="btn-end-restart" type="button">
          <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><path d="M13.65 2.35A8 8 0 1 0 16 8h-2a6 6 0 1 1-1.76-4.24L10 6h6V0l-2.35 2.35z" fill="currentColor"/></svg>
          Restart
        </button>
        <button id="btn-end-new" type="button">
          <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><rect x="1" y="1" width="14" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="5.4" cy="5.4" r="1.3" fill="currentColor"/><circle cx="10.6" cy="5.4" r="1.3" fill="currentColor"/><circle cx="5.4" cy="10.6" r="1.3" fill="currentColor"/><circle cx="10.6" cy="10.6" r="1.3" fill="currentColor"/></svg>
          New order
        </button>
      </div>
    </div>`;
  app.append(el);

  for (const [id, action] of [
    ['btn-end-restart', opts.onRestart],
    ['btn-end-new', opts.onNewOrder],
  ] as const) {
    const btn = el.querySelector<HTMLButtonElement>(`#${id}`)!;
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('click', action);
  }

  return {
    show(stats): void {
      (el.querySelector('#end-time') as HTMLElement).textContent = formatTime(stats.totalMs);
      (el.querySelector('#end-misses') as HTMLElement).textContent =
        stats.misses === 1 ? '1 miss' : `${stats.misses} misses`;
      const list = el.querySelector<HTMLElement>('#end-splits')!;
      list.innerHTML = stats.splits
        .map((ms, i) => `<li>${(i + 1) * 10 < 46 ? (i + 1) * 10 : 46} flags — ${formatTime(ms)}</li>`)
        .join('');
      (el.querySelector('#end-best') as HTMLElement).hidden = !stats.newBest;
      el.hidden = false;
    },
    hide(): void {
      el.hidden = true;
    },
  };
}
