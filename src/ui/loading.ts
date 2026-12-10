// The loading screen for Zen and for Cork's first fetch: the first-load loader's markup
// and CSS (index.html), with a cork globe baked from the real Cork renderer
// (scripts/build-cork-loader.mjs) and its own cork lines.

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
      <div class="loader-lines" aria-hidden="true">
        <span>Carving the mountains\u2026</span>
        <span>Sanding the cork\u2026</span>
        <span>Painting the oceans\u2026</span>
        <span>Gluing the coastlines\u2026</span>
        <span>Sharpening toothpicks\u2026</span>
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
 * Close a loader with a circle that shrinks into its globe, revealing the screen
 * behind it. Used by the first-load loader and the cork one.
 */
export function closeLoader(el: HTMLElement): void {
  const g = el.querySelector('.loader-globe')?.getBoundingClientRect();
  const at = g ? `${g.left + g.width / 2}px ${g.top + g.height / 2}px` : '50% 50%';
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.remove();
    return;
  }
  el.style.pointerEvents = 'none';
  el.style.clipPath = `circle(150vmax at ${at})`;
  // after one frame, so the first frame of what is behind is drawn before it shows
  requestAnimationFrame(() => {
    el.style.transition = 'clip-path 0.7s cubic-bezier(0.65, 0, 0.35, 1)';
    el.style.clipPath = `circle(0px at ${at})`;
    setTimeout(() => el.remove(), 750);
  });
}
