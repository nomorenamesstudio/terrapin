// Start and end screens, per the approved Mix mockup: cream Fraunces type on the
// globe veil, yellow primary pills and cream-outlined secondary ones.
import { formatTime, splitFlagCount } from '../game/run';
import { REGION_LABEL, REGION_ORDER } from '../regions';
import type { Region } from '../regions';
import type { Level } from '../types';
import { icon } from './icons';
import { createCredit } from './credit';
import { downloadBlob } from './share';

const LEVELS: Level[] = ['easy', 'medium', 'hard'];
const LABEL: Record<Level, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const HINT: Record<Level, string> = {
  easy: 'Country names and borders shown',
  medium: 'Borders shown, no names',
  hard: 'No names, no borders, true-size microstates',
};

export function createStartScreen(opts: {
  level: Level;
  region: Region;
  bestText(region: Region, level: Level): string | null;
  countFor(region: Region): number;
  onChooseLevel(level: Level): void;
  onChooseRegion(region: Region): void;
  onStart(): void;
  onOpenSettings(): void;
  onOpenStats(): void;
}): { show(): void; hide(): void; refresh(): void } {
  const app = document.querySelector<HTMLElement>('#app')!;
  const el = document.createElement('div');
  el.id = 'start-screen';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'start-title');
  el.innerHTML = `
    <div class="veil"></div>
    <button id="btn-stats" class="corner" type="button" aria-label="Statistics">${icon('stats')}</button>
    <button id="btn-settings" class="corner" type="button" aria-label="Settings">${icon('settings')}</button>
    <div class="sheet">
      <h1 id="start-title">Terrapin</h1>
      <div id="start-regions" role="group" aria-label="Region">
        ${REGION_ORDER.map(
          (r) =>
            `<button type="button" data-region="${r}" aria-pressed="${r === opts.region}">${REGION_LABEL[r]}</button>`,
        ).join('')}
      </div>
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
  el.querySelector('.sheet')!.append(createCredit('start-credit'));

  let currentRegion = opts.region;
  let currentLevel = opts.level;
  const hint = el.querySelector<HTMLElement>('#start-hint')!;
  const foot = el.querySelector<HTMLElement>('#start-foot')!;

  const paint = (): void => {
    hint.textContent = HINT[currentLevel];
    const bestText = opts.bestText(currentRegion, currentLevel);
    const count = opts.countFor(currentRegion);
    foot.textContent = bestText
      ? `Best ${bestText} \u00b7 ${REGION_LABEL[currentRegion]}, ${count} flags. New order every run.`
      : `${REGION_LABEL[currentRegion]}, ${count} flags. New order every run.`;
  };
  paint();

  const press = (selector: string, pressed: Element): void => {
    for (const b of el.querySelectorAll(selector))
      b.setAttribute('aria-pressed', String(b === pressed));
  };

  el.querySelector('#start-regions')!.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-region]');
    if (!btn) return;
    currentRegion = (btn as HTMLElement).dataset.region as Region;
    press('button[data-region]', btn);
    paint();
    opts.onChooseRegion(currentRegion);
  });
  el.querySelector('#start-levels')!.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-level]');
    if (!btn) return;
    currentLevel = (btn as HTMLElement).dataset.level as Level;
    press('button[data-level]', btn);
    paint();
    opts.onChooseLevel(currentLevel);
  });
  el.querySelector<HTMLButtonElement>('#btn-start')!.addEventListener('click', () => {
    opts.onStart();
  });
  el.querySelector<HTMLButtonElement>('#btn-settings')!.addEventListener('click', () => {
    opts.onOpenSettings();
  });
  el.querySelector<HTMLButtonElement>('#btn-stats')!.addEventListener('click', () => {
    opts.onOpenStats();
  });

  return {
    show(): void {
      el.hidden = false;
    },
    hide(): void {
      el.hidden = true;
    },
    refresh: paint,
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
  onWatchReplay(): void;
  onMenu(): void;
  shareUrl(): string;
  shareFile(): File | null;
  prepareShare(): Promise<File | null>;
  shareText(): string;
}): {
  show(stats: {
    level: Level;
    total: number;
    totalMs: number;
    misses: number;
    splits: number[];
    newBest: boolean;
  }): void;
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
      <button id="btn-end-replay" class="quiet" type="button">${icon('replay')}<span>Watch replay</span></button>
      <button id="btn-end-share" class="quiet" type="button">${icon('share')}<span id="share-label" aria-live="polite">Share</span></button>
      <button id="btn-end-menu" class="quiet" type="button">${icon('back')}<span>Back to menu</span></button>
    </div>`;
  app.append(el);

  const timeEl = el.querySelector<HTMLElement>('#end-time')!;
  const summary = el.querySelector<HTMLElement>('#end-summary')!;
  const splits = el.querySelector<HTMLElement>('#end-splits')!;
  const shareLabel = el.querySelector<HTMLElement>('#share-label')!;
  const playAgain = el.querySelector<HTMLButtonElement>('#btn-end-restart')!;
  const replay = el.querySelector<HTMLButtonElement>('#btn-end-replay')!;
  const share = el.querySelector<HTMLButtonElement>('#btn-end-share')!;

  playAgain.addEventListener('pointerdown', (e) => e.stopPropagation());
  replay.addEventListener('pointerdown', (e) => e.stopPropagation());
  share.addEventListener('pointerdown', (e) => e.stopPropagation());
  const menu = el.querySelector<HTMLButtonElement>('#btn-end-menu')!;
  menu.addEventListener('pointerdown', (e) => e.stopPropagation());
  menu.addEventListener('click', () => opts.onMenu());
  playAgain.addEventListener('click', () => opts.onPlayAgain());
  replay.addEventListener('click', () => opts.onWatchReplay());

  let sharing = false;
  const fallback = async (url: string): Promise<void> => {
    const file = opts.shareFile() ?? (await opts.prepareShare().catch(() => null));
    if (file) downloadBlob(file, 'terrapin.png');
    try {
      await copyText(url);
      shareLabel.textContent = file ? 'Image saved \u00b7 Link copied' : 'Link copied';
    } catch {
      shareLabel.textContent = file ? 'Image saved' : 'Share failed';
    }
  };

  share.addEventListener('click', () => {
    if (sharing) return;
    const url = opts.shareUrl();
    const file = opts.shareFile();
    const canShare = (navigator as Navigator & { canShare?(data: ShareData): boolean }).canShare;
    let acceptsFiles = false;
    try {
      acceptsFiles = !!file && !!canShare?.({ files: [file] });
    } catch {
      acceptsFiles = false; // some browsers throw on file payloads they cannot share
    }
    if (file && acceptsFiles && typeof navigator.share === 'function') {
      // navigator.share must run inside the tap (iOS Safari), so the image was built
      // when the run finished and nothing is rendered or awaited here.
      sharing = true;
      navigator
        // the link rides in the text: a share sheet may reject url alongside files
        .share({ files: [file], title: 'Terrapin', text: `${opts.shareText()}\n${url}` })
        .then(() => {
          shareLabel.textContent = 'Shared';
        })
        .catch((err: unknown) => {
          // a cancelled share sheet is not a failed share
          if ((err as DOMException | undefined)?.name !== 'AbortError') return fallback(url);
        })
        .finally(() => {
          sharing = false;
        });
      return;
    }
    sharing = true;
    void fallback(url).finally(() => {
      sharing = false;
    });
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
        at.textContent = `${splitFlagCount(i, stats.total)} flags`;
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
