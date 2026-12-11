// The loading screen for Zen and for Cork's first fetch: the first-load loader's markup
// and CSS (index.html), with a cork globe baked from the real Cork renderer
// (scripts/build-cork-loader.mjs) and its own cork lines.
import { t } from '../i18n';

// Waving flag sheets baked by scripts/build-loader.ts (Europe only).
const FLAGS = ['fr', 'de', 'it', 'es', 'pt', 'se', 'no', 'gr', 'pl', 'ie', 'nl', 'fi'];

const flag = FLAGS[Math.floor(Math.random() * FLAGS.length)];
const ART = ['loader/cork-64.webp', `loader/flags/${flag}.webp`];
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
        <div class="globe-frame"><div class="globe-spin"><img src="loader/cork-64.webp" alt="" decoding="async" /></div></div>
        <span class="pole"><span class="pick"></span><span class="cloth"><img src="loader/flags/${flag}.webp" alt="" decoding="async" /></span></span>
      </div>
      <div class="loader-lines" aria-hidden="true">
        <span>${t('loading.carving')}</span>
        <span>${t('loading.sanding')}</span>
        <span>${t('loading.painting')}</span>
        <span>${t('loading.gluing')}</span>
        <span>${t('loader.sharpening')}</span>
      </div>
      <p class="sr-only">${text}</p>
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
  return {
    remove(): void {
      closeLoader(el);
    },
  };
}

/**
 * Close a loader by opening a hole from its globe that grows until the screen behind
 * is fully shown. Used by the first-load loader and the cork one.
 */
export function closeLoader(el: HTMLElement): void {
  const g = el.querySelector('.loader-globe')?.getBoundingClientRect();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.remove();
    return;
  }
  const x = g ? g.left + g.width / 2 : innerWidth / 2;
  const y = g ? g.top + g.height / 2 : innerHeight / 2;
  el.style.setProperty('--hx', `${x}px`);
  el.style.setProperty('--hy', `${y}px`);
  el.style.pointerEvents = 'none';
  el.classList.add('loader-opening');
  // after one frame, so the first frame of what is behind is drawn before it shows
  requestAnimationFrame(() => {
    el.style.setProperty('--hole', `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 2}px`);
    setTimeout(() => el.remove(), 750);
  });
}
