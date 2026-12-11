// Start and end screens, per the approved Mix mockup: cream Fraunces type on the
// globe veil, yellow primary pills and cream-outlined secondary ones.
import { splitFlagCount } from '../game/run';
import { fmtTime, plural, t } from '../i18n';
import { REGION_LABEL } from '../regions';
import type { Region } from '../regions';
import type { Level } from '../types';
import type { ModeChoice, ZenLevel } from '../settings';
import { icon } from './icons';
import { createRegionPicker } from './region-picker';
import { downloadBlob, type CardLook } from './share';

const LEVELS: Level[] = ['easy', 'medium', 'hard'];
const LABEL: Record<Level, string> = {
  easy: t('level.easy'),
  medium: t('level.medium'),
  hard: t('level.hard'),
};
const HINT: Record<Level, string> = {
  easy: t('start.hint.easy'),
  medium: t('start.hint.medium'),
  hard: t('start.hint.hard'),
};
const ZEN_LEVELS: ZenLevel[] = ['easy', 'normal', 'hard'];
const ZEN_LABEL: Record<ZenLevel, string> = {
  easy: t('zenLevel.easy'),
  normal: t('zenLevel.normal'),
  hard: t('zenLevel.hard'),
};
const ZEN_HINT: Record<ZenLevel, string> = {
  easy: t('start.zenHint.easy'),
  normal: t('start.zenHint.normal'),
  hard: t('start.zenHint.hard'),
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
    <button id="btn-stats" class="corner" type="button" aria-label="${t('aria.statistics')}">${icon('stats')}</button>
    <button id="btn-settings" class="corner" type="button" aria-label="${t('aria.settings')}">${icon('settings')}</button>
    <div class="sheet">
      <img id="start-logo" src="/icon-disc.svg" alt="" width="73" height="73">
      <h1 id="start-title">Terrapin</h1>
      <div id="start-region-pick"></div>
      <div id="start-modes" class="choices" role="group" aria-label="${t('aria.mode')}">
        <button type="button" data-mode="practice" aria-pressed="${opts.mode === 'practice'}">${icon('practice')}<span>${t('mode.practice')}</span></button>
        <button type="button" data-mode="zen" aria-pressed="${opts.mode === 'zen'}">${icon('zen')}<span>${t('mode.zen')}</span></button>
        <button type="button" data-mode="speedrun" aria-pressed="${opts.mode === 'speedrun'}">${icon('timer')}<span>${t('mode.speedrun')}</span></button>
      </div>
      <div id="start-levels" role="group" aria-label="${t('aria.difficulty')}">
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
      <button id="btn-start" class="go" type="button">${icon('play')}<span>${t('start.start')}</span></button>
      <p id="start-notice" role="status" hidden></p>
    </div>`;
  app.append(el);

  let currentMode = opts.mode;
  let currentRegion = opts.region;
  let currentLevel = opts.level;
  let currentZenLevel = opts.zenLevel;
  const hint = el.querySelector<HTMLElement>('#start-hint')!;
  const startLabel = el.querySelector<HTMLElement>('#btn-start span')!;
  const noticeEl = el.querySelector<HTMLElement>('#start-notice')!;
  const regionPicker = createRegionPicker({
    mount: el.querySelector<HTMLElement>('#start-region-pick')!,
    listId: 'start-region-list',
    buttonId: 'start-regions',
    value: currentRegion,
    label: (r) => `${REGION_LABEL[r]} (${opts.countFor(r)})`,
    onChange: (r) => {
      currentRegion = r;
      paint();
      opts.onChooseRegion(currentRegion);
    },
  });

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
    regionPicker.setValue(currentRegion);
    const resume = currentMode === 'zen' && opts.zenSaved(currentRegion, currentZenLevel);
    setText(startLabel, resume ? t('start.continue') : t('start.start'));
    let text: string;
    if (currentMode === 'zen') text = ZEN_HINT[currentZenLevel];
    else if (currentMode === 'practice') text = t('start.practiceHint');
    else {
      const best = opts.bestText(currentRegion, currentLevel);
      text = `${HINT[currentLevel]}${best ? ` ${t('start.best', { time: best })}` : ''}`;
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

export function createEndScreen(opts: {
  onPlayAgain(): void;
  onWatchReplay(): void;
  onMenu(): void;
  shareFile(): File | null;
  prepareShare(): Promise<File | null>;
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
  el.setAttribute('aria-label', t('aria.runFinished'));
  el.innerHTML = `
    <div class="veil"></div>
    <div class="sheet">
      <div id="end-time" class="big"></div>
      <p id="end-summary"></p>
      <div id="end-splits"></div>
      <button id="btn-end-restart" class="go" type="button">${icon('again')}<span>${t('end.playAgain')}</span></button>
      <button id="btn-end-replay" class="quiet" type="button">${icon('replay')}<span>${t('end.watchReplay')}</span></button>
      <button id="btn-end-share" class="quiet" type="button">${icon('share')}<span>${t('end.share')}</span></button>
      <button id="btn-end-menu" class="quiet" type="button">${icon('back')}<span>${t('end.backToMenu')}</span></button>
    </div>`;
  app.append(el);

  // The share card: choose its look, see it, then share. Native <dialog> gives the top
  // layer, focus trap and Escape-to-close, outside #app so no globe input reaches it.
  const dialog = document.createElement('dialog');
  dialog.id = 'share-dialog';
  dialog.setAttribute('aria-labelledby', 'share-title');
  dialog.innerHTML = `
    <div class="share-panel">
      <h2 id="share-title">${t('share.title')}</h2>
      <div class="share-preview"><img id="share-preview" alt="${t('share.previewAlt')}" /><span class="share-loading" aria-hidden="true"></span></div>
      <div id="share-theme" class="choices" role="group" aria-label="${t('aria.cardTheme')}">
        <button type="button" data-theme="dark">${icon('dark')}<span>${t('theme.dark')}</span></button>
        <button type="button" data-theme="light">${icon('light')}<span>${t('theme.light')}</span></button>
      </div>
      <div id="share-style" class="choices" role="group" aria-label="${t('aria.cardGlobe')}">
        <button type="button" data-style="atlas">${icon('atlas')}<span>${t('style.atlas')}</span></button>
        <button type="button" data-style="lowpoly">${icon('lowpoly')}<span>${t('style.lowpoly')}</span></button>
        <button type="button" data-style="cork">${icon('cork')}<span>${t('style.cork')}</span></button>
      </div>
      <button id="btn-share-go" class="go" type="button">${icon('share')}<span id="share-label" aria-live="polite">${t('share.share')}</span></button>
      <button id="btn-share-close" class="quiet" type="button">${t('common.close')}</button>
    </div>`;
  document.body.append(dialog);
  const preview = dialog.querySelector<HTMLImageElement>('#share-preview')!;
  const previewBox = dialog.querySelector<HTMLElement>('.share-preview')!;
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
    previewBox.classList.add('pending');
    previewBox.setAttribute('aria-busy', 'true');
    void opts.prepareShare().then((file) => {
      if (!file || file !== opts.shareFile()) return; // a newer card is on its way
      URL.revokeObjectURL(previewUrl);
      previewUrl = URL.createObjectURL(file);
      preview.src = previewUrl;
      preview.classList.remove('pending');
      previewBox.classList.remove('pending');
      previewBox.removeAttribute('aria-busy');
      paintLook(); // a failed Cork load has fallen back to Atlas by now
      goBtn.disabled = false;
    });
  };
  const choose = (patch: Partial<CardLook>): void => {
    opts.onLook({ ...opts.look(), ...patch });
    paintLook();
    shareLabel.textContent = t('share.share');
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

  share.addEventListener('click', () => {
    shareLabel.textContent = t('share.share');
    paintLook();
    refreshPreview();
    dialog.showModal();
  });

  goBtn.addEventListener('click', () => {
    if (sharing) return;
    const file = opts.shareFile();
    if (!file) return; // the button is disabled while the card renders
    const nav = navigator as Navigator & { canShare?(data: ShareData): boolean };
    let acceptsFiles = false;
    try {
      // Called on navigator itself: a detached canShare throws "Illegal invocation"
      // in Safari, which used to send iOS to the download fallback.
      acceptsFiles = !!nav.canShare?.({ files: [file] });
    } catch {
      acceptsFiles = false; // some browsers throw on file payloads they cannot share
    }
    sharing = true;
    if (acceptsFiles && typeof navigator.share === 'function') {
      // The file was built before the tap: iOS only allows share inside the tap.
      navigator
        .share({ files: [file] })
        .then(() => {
          shareLabel.textContent = t('share.shared');
        })
        .catch((err: unknown) => {
          // a cancelled share sheet is not a failed share
          if ((err as DOMException | undefined)?.name !== 'AbortError')
            shareLabel.textContent = t('share.failed');
        })
        .finally(() => {
          sharing = false;
        });
      return;
    }
    downloadBlob(file, 'terrapin.png');
    shareLabel.textContent = t('share.saved');
    sharing = false;
  });

  return {
    show(stats): void {
      timeEl.textContent = fmtTime(stats.totalMs);
      const misses = plural('end.miss', stats.misses);
      summary.textContent = stats.newBest ? t('end.newBest', { misses }) : misses;
      splits.textContent = '';
      stats.splits.forEach((ms, i) => {
        const row = document.createElement('div');
        row.className = 'row';
        const at = document.createElement('span');
        at.textContent = plural('end.flags', splitFlagCount(i, stats.total));
        const time = document.createElement('span');
        time.textContent = fmtTime(ms);
        row.append(at, time);
        splits.append(row);
      });
      shareLabel.textContent = t('share.share');
      el.hidden = false;
    },
    hide(): void {
      if (dialog.open) dialog.close();
      el.hidden = true;
    },
  };
}
