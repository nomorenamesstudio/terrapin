// Start and end screens, per the approved Mix mockup: cream Fraunces type on the
// globe veil, yellow primary pills and cream-outlined secondary ones.
import { formatTime, splitFlagCount } from '../game/run';
import { REGION_LABEL, REGION_ORDER } from '../regions';
import type { Region } from '../regions';
import type { Level } from '../types';
import type { ModeChoice, ZenLevel } from '../settings';
import { icon } from './icons';
import { REGION_ICON } from './region-icons';
import { downloadBlob, type CardLook } from './share';

const LEVELS: Level[] = ['easy', 'medium', 'hard'];
const LABEL: Record<Level, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const HINT: Record<Level, string> = {
  easy: 'Country names and borders shown',
  medium: 'Borders shown, no names',
  hard: 'No names, no borders, true-size microstates',
};
const ZEN_LEVELS: ZenLevel[] = ['easy', 'normal', 'hard'];
const ZEN_LABEL: Record<ZenLevel, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
const ZEN_HINT: Record<ZenLevel, string> = {
  easy: 'Names on the globe and on the flag',
  normal: 'Flag with the country name',
  hard: 'Flag only',
};
const ZEN_ICON = { easy: 'easy', normal: 'medium', hard: 'hard' } as const;

export function createStartScreen(opts: {
  mode: ModeChoice;
  level: Level;
  zenLevel: ZenLevel;
  region: Region;
  bestText(region: Region, level: Level): string | null;
  countFor(region: Region): number;
  zenSaved(region: Region, level: ZenLevel): boolean;
  onChooseMode(mode: ModeChoice): void;
  onChooseLevel(level: Level): void;
  onChooseZenLevel(level: ZenLevel): void;
  onChooseRegion(region: Region): void;
  onStart(): void;
  onOpenSettings(): void;
  onOpenStats(): void;
}): { show(): void; hide(): void; refresh(): void; notice(text: string | null): void } {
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
      <img id="start-logo" src="/icon-disc.svg" alt="" width="73" height="73">
      <h1 id="start-title">Terrapin</h1>
      <div id="start-region-pick">
        <button id="start-regions" type="button" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="start-region-list" aria-label="Region" data-value="${opts.region}">
          <span class="region-icon" aria-hidden="true"></span><span class="region-name"></span>${icon('region')}
        </button>
        <ul id="start-region-list" role="listbox" aria-label="Region" hidden>
          ${REGION_ORDER.map(
            (r) =>
              `<li role="option" tabindex="-1" data-region="${r}" aria-selected="false"><span class="region-icon" aria-hidden="true">${REGION_ICON[r]}</span><span class="region-name"></span></li>`,
          ).join('')}
        </ul>
      </div>
      <div id="start-modes" class="choices" role="group" aria-label="Mode">
        <button type="button" data-mode="practice" aria-pressed="${opts.mode === 'practice'}">${icon('practice')}<span>Practice</span></button>
        <button type="button" data-mode="zen" aria-pressed="${opts.mode === 'zen'}">${icon('zen')}<span>Zen</span></button>
        <button type="button" data-mode="speedrun" aria-pressed="${opts.mode === 'speedrun'}">${icon('timer')}<span>Timed</span></button>
      </div>
      <div id="start-levels" role="group" aria-label="Difficulty">
        <span class="choices" data-mode-levels="speedrun">
          ${LEVELS.map(
            (l) =>
              `<button type="button" data-level="${l}" aria-pressed="${l === opts.level}">${icon(l)}<span>${LABEL[l]}</span></button>`,
          ).join('')}
        </span>
        <span class="choices" data-mode-levels="zen" hidden>
          ${ZEN_LEVELS.map(
            (l) =>
              `<button type="button" data-zen-level="${l}" aria-pressed="${l === opts.zenLevel}">${icon(ZEN_ICON[l])}<span>${ZEN_LABEL[l]}</span></button>`,
          ).join('')}
        </span>
      </div>
      <p id="start-hint"></p>
      <button id="btn-start" class="go" type="button">${icon('play')}<span>Start</span></button>
      <p id="start-notice" role="status" hidden></p>
    </div>`;
  app.append(el);

  let currentMode = opts.mode;
  let currentRegion = opts.region;
  let currentLevel = opts.level;
  let currentZenLevel = opts.zenLevel;
  const hint = el.querySelector<HTMLElement>('#start-hint')!;
  const regionBtn = el.querySelector<HTMLButtonElement>('#start-regions')!;
  const regionList = el.querySelector<HTMLElement>('#start-region-list')!;
  const startLabel = el.querySelector<HTMLElement>('#btn-start span')!;
  const noticeEl = el.querySelector<HTMLElement>('#start-notice')!;

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  // Text that changes fades in instead of snapping.
  const setText = (node: HTMLElement, text: string): void => {
    if (node.textContent === text) return;
    node.textContent = text;
    if (!calm.matches && node.animate)
      node.animate(
        [{ opacity: 0, transform: 'translateY(4px)' }], // one keyframe: it runs to the element's own style
        { duration: 220, easing: 'ease-out' },
      );
  };

  const paint = (): void => {
    for (const b of el.querySelectorAll<HTMLElement>('#start-modes button'))
      b.setAttribute('aria-pressed', String(b.dataset.mode === currentMode));
    for (const span of el.querySelectorAll<HTMLElement>('[data-mode-levels]'))
      span.hidden = span.dataset.modeLevels !== currentMode;
    for (const b of el.querySelectorAll<HTMLElement>('button[data-level]'))
      b.setAttribute('aria-pressed', String(b.dataset.level === currentLevel));
    for (const b of el.querySelectorAll<HTMLElement>('button[data-zen-level]'))
      b.setAttribute('aria-pressed', String(b.dataset.zenLevel === currentZenLevel));
    for (const o of regionList.querySelectorAll<HTMLElement>('[data-region]')) {
      const r = o.dataset.region as Region;
      o.querySelector('.region-name')!.textContent = `${REGION_LABEL[r]} (${opts.countFor(r)})`;
      o.setAttribute('aria-selected', String(r === currentRegion));
    }
    regionBtn.dataset.value = currentRegion;
    regionBtn.querySelector('.region-icon')!.innerHTML = REGION_ICON[currentRegion];
    regionBtn.querySelector('.region-name')!.textContent =
      `${REGION_LABEL[currentRegion]} (${opts.countFor(currentRegion)})`;
    const resume = currentMode === 'zen' && opts.zenSaved(currentRegion, currentZenLevel);
    setText(startLabel, resume ? 'Continue' : 'Start');
    let text: string;
    if (currentMode === 'zen') text = `${ZEN_HINT[currentZenLevel]}. Progress saved.`;
    else if (currentMode === 'practice') text = 'Names on the globe. A clock for fun, nothing saved.';
    else {
      const best = opts.bestText(currentRegion, currentLevel);
      text = `${HINT[currentLevel]}.${best ? ` Best ${best}.` : ''}`;
    }
    setText(hint, text);
  };
  paint();

  el.querySelector('#start-modes')!.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-mode]');
    if (!btn) return;
    currentMode = (btn as HTMLElement).dataset.mode as ModeChoice;
    noticeEl.hidden = true;
    paint();
    opts.onChooseMode(currentMode);
  });
  // Region is a custom listbox so each choice can carry its globe.
  const options = (): HTMLElement[] => [...regionList.querySelectorAll<HTMLElement>('[data-region]')];
  const closeRegions = (refocus = false): void => {
    if (regionList.hidden) return;
    regionList.hidden = true;
    regionBtn.setAttribute('aria-expanded', 'false');
    if (refocus) regionBtn.focus();
  };
  const openRegions = (): void => {
    regionList.hidden = false;
    regionBtn.setAttribute('aria-expanded', 'true');
    (options().find((o) => o.dataset.region === currentRegion) ?? options()[0]).focus();
  };
  const chooseRegion = (r: Region): void => {
    closeRegions(true);
    currentRegion = r;
    paint();
    opts.onChooseRegion(currentRegion);
  };
  regionBtn.addEventListener('click', () => (regionList.hidden ? openRegions() : closeRegions()));
  regionBtn.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      openRegions();
    }
  });
  regionList.addEventListener('click', (e) => {
    const o = (e.target as HTMLElement).closest<HTMLElement>('[data-region]');
    if (o) chooseRegion(o.dataset.region as Region);
  });
  regionList.addEventListener('keydown', (e) => {
    const list = options();
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') list[Math.min(list.length - 1, i + 1)].focus();
    else if (e.key === 'ArrowUp') list[Math.max(0, i - 1)].focus();
    else if (e.key === 'Home') list[0].focus();
    else if (e.key === 'End') list[list.length - 1].focus();
    else if (e.key === 'Enter' || e.key === ' ') chooseRegion(list[i].dataset.region as Region);
    else if (e.key === 'Escape') closeRegions(true);
    else if (e.key === 'Tab') closeRegions();
    else return;
    e.preventDefault();
    e.stopPropagation(); // Escape here closes the list, not the screen
  });
  document.addEventListener('pointerdown', (e) => {
    if (!(e.target as HTMLElement).closest('#start-region-pick')) closeRegions();
  });
  el.querySelector('#start-levels')!.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const zenBtn = target.closest('button[data-zen-level]');
    if (zenBtn) {
      currentZenLevel = (zenBtn as HTMLElement).dataset.zenLevel as ZenLevel;
      paint();
      opts.onChooseZenLevel(currentZenLevel);
      return;
    }
    const btn = target.closest('button[data-level]');
    if (!btn) return;
    currentLevel = (btn as HTMLElement).dataset.level as Level;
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
    notice(text: string | null): void {
      noticeEl.hidden = text === null;
      noticeEl.textContent = text ?? '';
    },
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
  look(): CardLook;
  onLook(look: CardLook): void;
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
      <button id="btn-end-share" class="quiet" type="button">${icon('share')}<span>Share</span></button>
      <button id="btn-end-menu" class="quiet" type="button">${icon('back')}<span>Back to menu</span></button>
    </div>`;
  app.append(el);

  // The share card: choose its look, see it, then share. Native <dialog> gives the top
  // layer, focus trap and Escape-to-close, outside #app so no globe input reaches it.
  const dialog = document.createElement('dialog');
  dialog.id = 'share-dialog';
  dialog.setAttribute('aria-labelledby', 'share-title');
  dialog.innerHTML = `
    <div class="share-panel">
      <h2 id="share-title">Share card</h2>
      <div class="share-preview"><img id="share-preview" alt="Preview of the share card" /></div>
      <div id="share-theme" class="choices" role="group" aria-label="Card theme">
        <button type="button" data-theme="dark">${icon('dark')}<span>Dark</span></button>
        <button type="button" data-theme="light">${icon('light')}<span>Light</span></button>
      </div>
      <div id="share-style" class="choices" role="group" aria-label="Card globe">
        <button type="button" data-style="atlas">${icon('atlas')}<span>Atlas</span></button>
        <button type="button" data-style="lowpoly">${icon('lowpoly')}<span>Low-poly</span></button>
        <button type="button" data-style="cork">${icon('cork')}<span>Cork</span></button>
      </div>
      <button id="btn-share-go" class="go" type="button">${icon('share')}<span id="share-label" aria-live="polite">Share</span></button>
      <button id="btn-share-close" class="quiet" type="button">Close</button>
    </div>`;
  document.body.append(dialog);
  const preview = dialog.querySelector<HTMLImageElement>('#share-preview')!;
  const goBtn = dialog.querySelector<HTMLButtonElement>('#btn-share-go')!;
  let previewUrl = '';
  const paintLook = (): void => {
    const look = opts.look();
    for (const b of dialog.querySelectorAll<HTMLElement>('[data-theme]'))
      b.setAttribute('aria-pressed', String(b.dataset.theme === look.theme));
    for (const b of dialog.querySelectorAll<HTMLElement>('[data-style]'))
      b.setAttribute('aria-pressed', String(b.dataset.style === look.style));
  };
  // The preview follows the card being built; Share waits for it (iOS needs the file
  // ready inside the tap).
  const refreshPreview = (): void => {
    goBtn.disabled = true;
    preview.classList.add('pending');
    void opts.prepareShare().then((file) => {
      if (!file || file !== opts.shareFile()) return; // a newer card is on its way
      URL.revokeObjectURL(previewUrl);
      previewUrl = URL.createObjectURL(file);
      preview.src = previewUrl;
      preview.classList.remove('pending');
      paintLook(); // a failed Cork load has fallen back to Atlas by now
      goBtn.disabled = false;
    });
  };
  const choose = (patch: Partial<CardLook>): void => {
    opts.onLook({ ...opts.look(), ...patch });
    paintLook();
    shareLabel.textContent = 'Share';
    refreshPreview();
  };
  dialog.querySelector('#share-theme')!.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-theme]');
    if (b) choose({ theme: b.dataset.theme as CardLook['theme'] });
  });
  dialog.querySelector('#share-style')!.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-style]');
    if (b) choose({ style: b.dataset.style as CardLook['style'] });
  });
  dialog.querySelector('#btn-share-close')!.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });

  const timeEl = el.querySelector<HTMLElement>('#end-time')!;
  const summary = el.querySelector<HTMLElement>('#end-summary')!;
  const splits = el.querySelector<HTMLElement>('#end-splits')!;
  const shareLabel = dialog.querySelector<HTMLElement>('#share-label')!;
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
    shareLabel.textContent = 'Share';
    paintLook();
    refreshPreview();
    dialog.showModal();
  });

  goBtn.addEventListener('click', () => {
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
      if (dialog.open) dialog.close();
      el.hidden = true;
    },
  };
}
