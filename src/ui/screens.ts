// Start and end screens, per the approved Mix mockup: cream Fraunces type on the
// globe veil, yellow primary pills and cream-outlined secondary ones.
import { formatTime } from '../game/run';
import type { Level } from '../types';
import { icon } from './icons';

const LEVELS: Level[] = ['easy', 'medium', 'hard'];
const LABEL: Record<Level, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const HINT: Record<Level, string> = {
  easy: 'Country names and borders shown',
  medium: 'Borders shown, no names',
  hard: 'No names, no borders, true-size microstates',
};

export function createStartScreen(opts: {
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
    <div class="veil"></div>
    <div class="sheet">
      <h1 id="start-title">Terrapin</h1>
      <div id="start-levels" role="group" aria-label="Difficulty">
        ${LEVELS.map(
          (l) =>
            `<button type="button" data-level="${l}" aria-pressed="${l === opts.level}">${icon(l)}<span>${LABEL[l]}</span></button>`,
        ).join('')}
      </div>
      <p id="start-hint"></p>
      <button id="btn-start" class="go" type="button">${icon('play')}<span>Start</span></button>
      <p id="start-foot"></p>
    </div>`;
  app.append(el);

  let current = opts.level;
  const best: Record<Level, string | null> = { ...opts.bestTexts };
  const hint = el.querySelector<HTMLElement>('#start-hint')!;
  const foot = el.querySelector<HTMLElement>('#start-foot')!;

  const paint = (): void => {
    hint.textContent = HINT[current];
    const bestText = best[current];
    foot.textContent = bestText
      ? `Best ${bestText} \u00b7 Europe, 46 flags. New order every run.`
      : 'Europe, 46 flags. New order every run.';
  };
  paint();

  const setBestText = (level: Level, text: string | null): void => {
    best[level] = text;
    if (level === current) paint();
  };

  el.querySelector('#start-levels')!.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-level]');
    if (!btn) return;
    current = (btn as HTMLElement).dataset.level as Level;
    for (const b of el.querySelectorAll('button[data-level]'))
      b.setAttribute('aria-pressed', String(b === btn));
    paint();
    opts.onChooseLevel(current);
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

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  if (!ok) throw new Error('copy failed');
}

export function createEndScreen(opts: {
  onPlayAgain(): void;
  shareUrl(): string;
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
  el.setAttribute('aria-label', 'Run finished');
  el.innerHTML = `
    <div class="veil"></div>
    <div class="sheet">
      <div id="end-time" class="big"></div>
      <p id="end-summary"></p>
      <div id="end-splits"></div>
      <button id="btn-end-restart" class="go" type="button">${icon('again')}<span>Play again</span></button>
      <button id="btn-end-share" class="quiet" type="button">${icon('share')}<span id="share-label">Share</span></button>
    </div>`;
  app.append(el);

  const timeEl = el.querySelector<HTMLElement>('#end-time')!;
  const summary = el.querySelector<HTMLElement>('#end-summary')!;
  const splits = el.querySelector<HTMLElement>('#end-splits')!;
  const shareLabel = el.querySelector<HTMLElement>('#share-label')!;
  const playAgain = el.querySelector<HTMLButtonElement>('#btn-end-restart')!;
  const share = el.querySelector<HTMLButtonElement>('#btn-end-share')!;

  playAgain.addEventListener('pointerdown', (e) => e.stopPropagation());
  share.addEventListener('pointerdown', (e) => e.stopPropagation());
  playAgain.addEventListener('click', () => opts.onPlayAgain());

  let sharing = false;
  share.addEventListener('click', async () => {
    if (sharing) return;
    sharing = true;
    const url = opts.shareUrl();
    try {
      if (typeof navigator.share === 'function') {
        try {
          await navigator.share({ title: 'Terrapin', url });
        } catch (err) {
          // a cancelled share sheet is not a failed share
          if ((err as DOMException).name !== 'AbortError') {
            await copyText(url);
            shareLabel.textContent = 'Link copied';
          }
        }
      } else {
        await copyText(url);
        shareLabel.textContent = 'Link copied';
      }
    } catch {
      // clipboard blocked: leave the label alone rather than claim a copy
    } finally {
      sharing = false;
    }
  });

  return {
    show(stats): void {
      timeEl.textContent = formatTime(stats.totalMs);
      const misses = `${stats.misses} ${stats.misses === 1 ? 'miss' : 'misses'}`;
      summary.textContent = stats.newBest ? `New best, ${misses}` : misses;
      splits.textContent = '';
      stats.splits.forEach((ms, i) => {
        const row = document.createElement('div');
        row.className = 'row';
        const at = document.createElement('span');
        at.textContent = `${Math.min((i + 1) * 10, 46)} flags`;
        const t = document.createElement('span');
        t.textContent = formatTime(ms);
        row.append(at, t);
        splits.append(row);
      });
      shareLabel.textContent = 'Share';
      el.hidden = false;
    },
    hide(): void {
      el.hidden = true;
    },
  };
}
