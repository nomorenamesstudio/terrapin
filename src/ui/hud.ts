// In-run HUD: timer, flags left, the touch buttons (Restart / New order), and the
// miss/status flashes. Plain boxes with colours and sizes from CSS custom properties;
// a visual design pass comes after this task.
export function createHud(handlers: { onRestart(): void; onNewOrder(): void }): {
  show(): void;
  hide(): void;
  setTimer(text: string): void;
  setFlagsLeft(left: number): void;
  setLastSplit(text: string): void;
  flash(text: string): void;
} {
  const app = document.querySelector<HTMLElement>('#app')!;
  const hud = document.createElement('div');
  hud.id = 'hud';
  hud.hidden = true;
  hud.innerHTML = `
    <div id="hud-top">
      <span id="hud-left"></span>
      <span id="hud-timer">0:00.0</span>
      <span id="hud-split" style="visibility: hidden"></span>
    </div>
    <div id="hud-buttons">
      <button id="btn-restart" type="button">
        <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><path d="M13.65 2.35A8 8 0 1 0 16 8h-2a6 6 0 1 1-1.76-4.24L10 6h6V0l-2.35 2.35z" fill="currentColor"/></svg>
        Restart
      </button>
      <button id="btn-new-order" type="button">
        <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><rect x="1" y="1" width="14" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="5.4" cy="5.4" r="1.3" fill="currentColor"/><circle cx="10.6" cy="5.4" r="1.3" fill="currentColor"/><circle cx="5.4" cy="10.6" r="1.3" fill="currentColor"/><circle cx="10.6" cy="10.6" r="1.3" fill="currentColor"/></svg>
        New order
      </button>
    </div>
    <div id="status" role="status" aria-live="polite"></div>`;
  app.append(hud);

  // Buttons must never reach the globe's gesture or key handling, so their pointer
  // events stop before bubbling to #app.
  for (const id of ['btn-restart', 'btn-new-order'] as const) {
    const btn = hud.querySelector<HTMLButtonElement>(`#${id}`)!;
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('click', () => (id === 'btn-restart' ? handlers.onRestart() : handlers.onNewOrder()));
  }

  const status = hud.querySelector<HTMLElement>('#status')!;
  let flashTimer: ReturnType<typeof setTimeout> | undefined;

  return {
    show(): void {
      hud.hidden = false;
    },
    hide(): void {
      hud.hidden = true;
    },
    setTimer(text: string): void {
      (hud.querySelector('#hud-timer') as HTMLElement).textContent = text;
    },
    setFlagsLeft(left: number): void {
      (hud.querySelector('#hud-left') as HTMLElement).textContent = `${left} left`;
    },
    setLastSplit(text: string): void {
      const split = hud.querySelector('#hud-split') as HTMLElement;
      split.textContent = text;
      split.style.visibility = text === '' ? 'hidden' : 'visible'; // no bare chip
    },
    flash(text: string): void {
      status.textContent = text;
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => {
        status.textContent = '';
      }, 1500);
    },
  };
}
