// In-run HUD, per the approved Mix mockup: a centred timer and count, no boxes,
// and a round Restart button bottom left. The country name is drawn by the pin
// layer above the planted flags; this whole HUD shares that top layer.
import { icon } from './icons';

export function createHud(handlers: { onRestart(): void; onStop(): void }): {
  show(): void;
  hide(): void;
  setTimer(text: string): void;
  setCount(done: number, total: number): void;
  flash(text: string): void;
  setCountdown(text: string): void;
  setPlayback(on: boolean): void;
} {
  const app = document.querySelector<HTMLElement>('#app')!;
  const hud = document.createElement('div');
  hud.id = 'hud';
  hud.hidden = true;
  hud.innerHTML = `
    <div id="hud-top">
      <div id="hud-timer">0:00.0</div>
      <div id="hud-count"></div>
    </div>
    <div id="hud-buttons">
      <button id="btn-restart" type="button" aria-label="Restart">${icon('again')}</button>
    </div>
    <button id="btn-stop" type="button" aria-label="Stop replay" hidden>${icon('stop')}<span>Stop</span></button>
    <div id="status" role="status" aria-live="polite"></div>
    <div id="countdown" role="status" aria-live="assertive"></div>`;
  app.append(hud);

  // The button must never reach the globe's gesture or key handling, so its pointer
  // events stop before bubbling to #app.
  const btn = hud.querySelector<HTMLButtonElement>('#btn-restart')!;
  btn.addEventListener('pointerdown', (e) => e.stopPropagation());
  btn.addEventListener('click', () => handlers.onRestart());
  const stopBtn = hud.querySelector<HTMLButtonElement>('#btn-stop')!;
  stopBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  stopBtn.addEventListener('click', () => handlers.onStop());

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
    setTimer(text: string): void {
      timer.textContent = text;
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
      // During a replay the run is frozen: only Stop is offered.
      btn.hidden = on;
      stopBtn.hidden = !on;
      if (on) {
        status.textContent = '';
        count.textContent = '';
      }
    },
  };
}
