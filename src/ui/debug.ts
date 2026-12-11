// A debug button for testing (only with `?debug` in the URL): finishes the game in
// progress at once, every remaining flag placed, so the end screen can be checked.
import { t } from '../i18n';

let handler: (() => void) | null = null;
let button: HTMLButtonElement | null = null;

// read at load: the app rewrites the address bar once a run starts
const ENABLED = typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug');

/** The current game's skip, or null when nothing can be finished. */
export function setDebugSkip(fn: (() => void) | null): void {
  if (!ENABLED) return;
  handler = fn;
  if (!button) {
    button = document.createElement('button');
    button.type = 'button';
    button.id = 'btn-debug-end';
    button.textContent = t('debug.end');
    button.style.cssText =
      'position:fixed;right:16px;bottom:calc(env(safe-area-inset-bottom,0px) + 16px);z-index:60;padding:10px 14px;border-radius:22px;background:#c0262d;color:#fff;font:600 14px system-ui;pointer-events:auto';
    for (const type of ['pointerdown', 'pointerup'] as const)
      button.addEventListener(type, (e) => e.stopPropagation());
    button.addEventListener('click', () => handler?.());
    document.body.append(button);
  }
  button.hidden = !fn;
}
