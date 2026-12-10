// The calm loading screen for Zen and for Cork's first fetch: the first-load loader's
// markup and CSS (index.html) with a cork globe baked from the real Cork renderer
// (scripts/build-cork-loader.mjs), one line of text and a bar for the real download.
import { onLoadProgress } from '../globe/progress';

// Waving flag sheets baked by scripts/build-loader.ts (Europe only).
const FLAGS = ['fr', 'de', 'it', 'es', 'pt', 'se', 'no', 'gr', 'pl', 'ie', 'nl', 'fi'];

const flag = FLAGS[Math.floor(Math.random() * FLAGS.length)];
const ART = ['loader/cork-tilt.webp', `loader/flags/${flag}.webp`];
const held: HTMLImageElement[] = [];

/** Fetch and decode the art ahead: when Zen starts the main thread is too busy to load it. */
export function preloadLoading(): void {
  if (held.length) return;
  for (const src of ART) {
    const img = new Image();
    img.src = src;
    void img.decode().catch(() => {}); // a failed preload just means the fallback circle shows
    held.push(img);
  }
}

export function createLoading(id: string, label: string, text: string): { remove(): void } {
  const el = document.createElement('div');
  el.id = id;
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', label);
  el.setAttribute('aria-live', 'polite');
  el.innerHTML = `
    <div class="zen-loading-inner">
      <div class="loader-globe cork-loader-globe" aria-hidden="true">
        <span class="globe-fallback"></span>
        <div class="globe-frame"><div class="globe-spin"><img src="loader/cork-tilt.webp" alt="" decoding="async" /></div></div>
        <span class="pole"><span class="pick"></span><span class="cloth"><img src="loader/flags/${flag}.webp" alt="" decoding="async" /></span></span>
      </div>
      <p>${text}</p>
      <div class="lw-bar" role="progressbar" aria-label="Loading" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div>
    </div>`;
  document.body.append(el);
  // Preloaded art is already complete: show it at once rather than wait for a load event
  // the busy main thread would deliver late.
  const reveal = (img: HTMLImageElement, box: HTMLElement): void => {
    if (img.complete && img.naturalWidth > 0) box.classList.add('ready');
    else img.addEventListener('load', () => box.classList.add('ready'));
  };
  const globe = el.querySelector<HTMLElement>('.loader-globe')!;
  reveal(el.querySelector<HTMLImageElement>('.globe-spin img')!, globe);
  const cloth = el.querySelector<HTMLElement>('.cloth')!;
  reveal(cloth.querySelector('img')!, cloth);
  const bar = el.querySelector<HTMLElement>('.lw-bar')!;
  const fill = bar.querySelector<HTMLElement>('i')!;
  const set = (fraction: number): void => {
    const f = Math.max(0.04, Math.min(1, fraction)); // never an empty bar
    fill.style.transform = `scaleX(${f})`;
    bar.setAttribute('aria-valuenow', String(Math.round(f * 100)));
  };
  set(0);
  onLoadProgress(set);
  return {
    remove(): void {
      onLoadProgress(null);
      el.remove();
    },
  };
}
