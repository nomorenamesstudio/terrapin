// Zen's in-run UI: a count, a back arrow that never asks, a mute toggle, a deliberate
// Start over and a calm end sheet over the painted globe. Loaded with Zen only.
import speakerHigh from '@phosphor-icons/core/assets/bold/speaker-high-bold.svg?raw';
import speakerSlash from '@phosphor-icons/core/assets/bold/speaker-slash-bold.svg?raw';
import { plural, t } from '../i18n';
import { icon } from '../ui/icons';

export type ZenUi = {
  setCount(done: number, total: number): void;
  flash(text: string): void;
  setMuted(muted: boolean): void;
  showEnd(total: number): void;
  hideEnd(): void;
  dispose(): void;
};

const speaker = (raw: string): string =>
  raw.replace('<svg ', '<svg class="ph" aria-hidden="true" focusable="false" ');

export function createZenUi(
  root: HTMLElement,
  handlers: {
    onBack(): void;
    onRestart(): void;
    onMute(): void;
  },
): ZenUi {
  const hud = document.createElement('div');
  hud.id = 'zen-hud';
  hud.innerHTML = `
    <button id="zen-back" class="zen-round" type="button" aria-label="${t('aria.backToMenu')}">${icon('back')}</button>
    <div id="zen-top"><div id="zen-count" role="status" aria-live="polite"></div></div>
    <button id="zen-mute" class="zen-round" type="button" aria-label="${t('zen.mute')}" aria-pressed="false"></button>
    <button id="zen-restart" class="zen-pill" type="button">${t('zen.startOver')}</button>
    <div id="zen-status" role="status" aria-live="polite"></div>`;
  root.append(hud);

  const end = document.createElement('dialog');
  end.id = 'zen-end';
  end.setAttribute('aria-labelledby', 'zen-end-title');
  end.innerHTML = `
    <div class="zen-end-sheet">
      <h2 id="zen-end-title">${t('zen.endTitle')}</h2>
      <p id="zen-end-summary"></p>
      <button id="zen-end-menu" class="go" type="button">${icon('back')}<span>${t('end.backToMenu')}</span></button>
      <button id="zen-end-restart" class="quiet" type="button">${t('zen.startOver')}</button>
    </div>`;
  root.append(end);

  const reset = document.createElement('dialog');
  reset.id = 'zen-reset-dialog';
  reset.setAttribute('aria-labelledby', 'zen-reset-title');
  reset.setAttribute('aria-describedby', 'zen-reset-hint');
  reset.innerHTML = `
    <div class="zen-reset-panel">
      <h2 id="zen-reset-title">${t('zen.resetTitle')}</h2>
      <p id="zen-reset-hint">${t('zen.resetHint')}</p>
      <button id="zen-reset-keep" class="go" type="button">${t('zen.keepPainting')}</button>
      <button id="zen-reset-confirm" class="quiet danger" type="button">${t('zen.startOver')}</button>
    </div>`;
  root.append(reset);

  const quiet = (el: HTMLElement): void => {
    for (const type of ['pointerdown', 'pointerup', 'pointercancel'] as const)
      el.addEventListener(type, (event) => event.stopPropagation());
    el.addEventListener('wheel', (event) => event.stopPropagation(), { passive: false });
  };

  const back = hud.querySelector<HTMLButtonElement>('#zen-back')!;
  const mute = hud.querySelector<HTMLButtonElement>('#zen-mute')!;
  const restart = hud.querySelector<HTMLButtonElement>('#zen-restart')!;
  const count = hud.querySelector<HTMLElement>('#zen-count')!;
  const status = hud.querySelector<HTMLElement>('#zen-status')!;
  const endMenu = end.querySelector<HTMLButtonElement>('#zen-end-menu')!;
  const endRestart = end.querySelector<HTMLButtonElement>('#zen-end-restart')!;
  const keep = reset.querySelector<HTMLButtonElement>('#zen-reset-keep')!;
  const confirm = reset.querySelector<HTMLButtonElement>('#zen-reset-confirm')!;
  const summary = end.querySelector<HTMLElement>('#zen-end-summary')!;
  for (const button of [back, mute, restart, endMenu, endRestart, keep, confirm]) quiet(button);

  back.addEventListener('click', () => handlers.onBack());
  mute.addEventListener('click', () => handlers.onMute());
  restart.addEventListener('click', () => {
    if (!reset.open) reset.showModal();
    keep.focus();
  });
  endMenu.addEventListener('click', () => handlers.onBack());
  endRestart.addEventListener('click', () => {
    if (!reset.open) reset.showModal();
    keep.focus();
  });
  keep.addEventListener('click', () => reset.close());
  confirm.addEventListener('click', () => {
    reset.close();
    handlers.onRestart();
  });
  reset.addEventListener('close', () => {
    if (!end.open) root.focus({ preventScroll: true });
  });
  end.addEventListener('close', () => root.focus({ preventScroll: true }));

  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  return {
    setCount(done, total) {
      count.textContent = `${done} / ${total}`;
    },
    flash(text) {
      status.textContent = text;
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => {
        status.textContent = '';
      }, 2400);
    },
    setMuted(muted) {
      mute.setAttribute('aria-pressed', String(muted));
      mute.setAttribute('aria-label', t(muted ? 'zen.unmute' : 'zen.mute'));
      mute.innerHTML = speaker(muted ? speakerSlash : speakerHigh);
    },
    showEnd(total) {
      summary.textContent = plural('zen.flagsPlaced', total);
      hud.hidden = true; // the end sheet is the only UI over the painted globe
      if (!end.open) end.showModal();
      endMenu.focus();
    },
    hideEnd() {
      if (end.open) end.close();
      hud.hidden = false;
    },
    dispose() {
      clearTimeout(flashTimer);
      if (reset.open) reset.close();
      if (end.open) end.close();
    },
  };
}
