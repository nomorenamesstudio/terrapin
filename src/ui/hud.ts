// In-run HUD, per the approved Mix mockup: a centred timer and count, no boxes,
// a round Back button top left and a round Restart button bottom left. The country
// name is drawn by the pin layer above the planted flags; this whole HUD shares
// that top layer.
import { t } from '../i18n';
import { icon } from './icons';

export function createHud(handlers: {
  onBack(): void;
  onRestart(): void;
  onStop(): void;
  onLeave(): void;
  onHints(on: boolean): void;
}): {
  show(): void;
  hide(): void;
  visible(): boolean;
  setTimer(text: string): void;
  setPractice(on: boolean, hints?: boolean): void;
  setCount(done: number, total: number): void;
  flash(text: string): void;
  setCountdown(text: string): void;
  setPlayback(on: boolean): void;
  confirmLeave(): void;
  leaveOpen(): boolean;
} {
  const app = document.querySelector<HTMLElement>('#app')!;
  const hud = document.createElement('div');
  hud.id = 'hud';
  hud.hidden = true;
  hud.innerHTML = `
    <button id="btn-back" type="button" aria-label="${t('aria.backToMenu')}">${icon('back')}</button>
    <button id="btn-hints" type="button" aria-pressed="true" hidden>${icon('hint')}<span>${t('hud.hints')}</span></button>
    <div id="hud-top">
      <div id="hud-timer">0:00.0</div>
      <div id="hud-count"></div>
    </div>
    <div id="hud-buttons">
      <button id="btn-restart" type="button" aria-label="${t('aria.restart')}">${icon('again')}</button>
    </div>
    <button id="btn-stop" type="button" aria-label="${t('aria.stopReplay')}" hidden>${icon('stop')}<span>${t('hud.stop')}</span></button>
    <div id="status" role="status" aria-live="polite"></div>
    <div id="countdown" role="status" aria-live="assertive"></div>`;
  app.append(hud);

  // The buttons must never reach the globe's gesture or key handling, so their
  // pointer and wheel events stop before bubbling to #app.
  const quiet = (el: HTMLElement): void => {
    for (const type of ['pointerdown', 'pointerup', 'pointercancel'] as const)
      el.addEventListener(type, (e) => e.stopPropagation());
    el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: false });
  };

  const backBtn = hud.querySelector<HTMLButtonElement>('#btn-back')!;
  const btn = hud.querySelector<HTMLButtonElement>('#btn-restart')!;
  const stopBtn = hud.querySelector<HTMLButtonElement>('#btn-stop')!;
  const hintsBtn = hud.querySelector<HTMLButtonElement>('#btn-hints')!;
  quiet(hintsBtn);
  hintsBtn.addEventListener('click', () => {
    const on = hintsBtn.getAttribute('aria-pressed') !== 'true';
    hintsBtn.setAttribute('aria-pressed', String(on));
    handlers.onHints(on);
  });
  quiet(backBtn);
  quiet(btn);
  quiet(stopBtn);
  backBtn.addEventListener('click', () => handlers.onBack());
  btn.addEventListener('click', () => handlers.onRestart());
  stopBtn.addEventListener('click', () => handlers.onStop());

  // The confirmation lives outside #app so its pointer, wheel and key events can
  // reach neither the globe controls nor the run. Native <dialog> supplies the top
  // layer, focus trap, inert backdrop and Escape-to-close.
  const leave = document.createElement('dialog');
  leave.id = 'leave-dialog';
  leave.setAttribute('aria-labelledby', 'leave-title');
  leave.setAttribute('aria-describedby', 'leave-hint');
  leave.innerHTML = `
    <div class="leave-panel">
      <h2 id="leave-title">${t('hud.leaveTitle')}</h2>
      <p id="leave-hint">${t('hud.leaveHint')}</p>
      <button id="btn-leave-keep" class="go" type="button">${t('hud.keepPlaying')}</button>
      <button id="btn-leave" class="quiet danger" type="button">${t('hud.leave')}</button>
    </div>`;
  document.body.append(leave);
  const keep = leave.querySelector<HTMLButtonElement>('#btn-leave-keep')!;
  const leaveBtn = leave.querySelector<HTMLButtonElement>('#btn-leave')!;

  keep.addEventListener('click', () => leave.close());
  leaveBtn.addEventListener('click', () => {
    leave.close();
    handlers.onLeave();
  });
  // A backdrop tap closes the modal; a tap inside the panel does not.
  leave.addEventListener('click', (e) => {
    if (e.target === leave) leave.close();
  });
  leave.addEventListener('close', () => {
    // focus goes to the globe: on the arrow, Space would reopen this instead of committing
    if (!hud.hidden) app.focus({ preventScroll: true });
  });

  const status = hud.querySelector<HTMLElement>('#status')!;
  const timer = hud.querySelector<HTMLElement>('#hud-timer')!;
  const count = hud.querySelector<HTMLElement>('#hud-count')!;
  const countdown = hud.querySelector<HTMLElement>('#countdown')!;
  let flashTimer: ReturnType<typeof setTimeout> | undefined;

  return {
    show(): void {
      hud.hidden = false;
    },
    hide(): void {
      hud.hidden = true;
    },
    visible(): boolean {
      return !hud.hidden;
    },
    setTimer(text: string): void {
      timer.textContent = text;
    },
    setPractice(on: boolean, hints = true): void {
      hud.classList.toggle('practice', on);
      if (on) timer.dataset.practice = t('hud.practiceLabel');
      else delete timer.dataset.practice;
      hintsBtn.hidden = !on;
      hintsBtn.setAttribute('aria-pressed', String(hints));
    },
    setCount(done: number, total: number): void {
      count.textContent = `${done} / ${total}`;
    },
    setCountdown(text: string): void {
      countdown.textContent = text;
    },
    flash(text: string): void {
      status.textContent = text;
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => {
        status.textContent = '';
      }, 1500);
    },
    setPlayback(on: boolean): void {
      // During a replay the run is frozen: only Stop (and the way out) is offered.
      btn.hidden = on;
      stopBtn.hidden = !on;
      if (on) {
        status.textContent = '';
        count.textContent = '';
      }
    },
    confirmLeave(): void {
      if (!leave.open) leave.showModal();
      keep.focus();
    },
    leaveOpen(): boolean {
      return leave.open;
    },
  };
}
