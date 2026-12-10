// The calm loading screen for Zen and for Cork's first fetch: a slowly turning cork globe
// with a flag on a toothpick, one line of text and a bar that follows the real download.
import { onLoadProgress } from '../globe/progress';

const FLAGS = ['jp', 'br', 'ke', 'se', 'ca', 'nz', 'pt', 'cl'];

export function createLoading(id: string, label: string, text: string): { remove(): void } {
  const flag = FLAGS[Math.floor(Math.random() * FLAGS.length)];
  const el = document.createElement('div');
  el.id = id;
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', label);
  el.setAttribute('aria-live', 'polite');
  el.innerHTML = `
    <div class="zen-loading-inner">
      <div class="lw-globe" aria-hidden="true">
        <div class="lw-sphere"><i class="lw-spin"></i><i class="lw-shade"></i></div>
        <span class="lw-pole"><i class="lw-pick"></i><span class="lw-cloth"><img src="flags/${flag}.svg" alt="" /></span></span>
      </div>
      <p>${text}</p>
      <div class="lw-bar" role="progressbar" aria-label="Loading" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div>
    </div>`;
  document.body.append(el);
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
