// Setup pacing for the Cork globe, plus an on-device timing readout (`?timing` in the URL)
// so a phone can show which step holds the page still.
const marks: [string, number][] = [];
// read at load: the app rewrites the address bar on some choices
const TIMING = typeof location !== 'undefined' && new URLSearchParams(location.search).has('timing');
let last = 0;

/**
 * Note that the work labelled `done` just finished, then give the browser one frame to
 * paint, so the loading screen keeps moving between the heavy synchronous steps.
 */
export function setupStep(done: string): Promise<void> {
  if (last) marks.push([done, Math.round(performance.now() - last)]);
  return new Promise((resolve) =>
    requestAnimationFrame(() =>
      setTimeout(() => {
        last = performance.now();
        resolve();
      }, 0),
    ),
  );
}

/** With `?timing`: show the step times and the longest frame gaps of the next 3 s. */
export function showTimings(): void {
  if (!TIMING) return;
  const gaps: number[] = [];
  let prev = performance.now();
  const end = prev + 3000;
  const tick = (t: number): void => {
    gaps.push(Math.round(t - prev));
    prev = t;
    if (t < end) requestAnimationFrame(tick);
    else {
      const box = document.createElement('pre');
      box.style.cssText =
        'position:fixed;left:8px;bottom:8px;z-index:99;margin:0;padding:8px;background:#000c;color:#fff;font:11px/1.3 monospace;pointer-events:none';
      box.textContent = [
        ...marks.map(([k, v]) => `${k}: ${v} ms`),
        `worst frames after: ${gaps.sort((a, b) => b - a).slice(0, 3).join(', ')} ms`,
      ].join('\n');
      document.body.append(box);
      marks.length = 0;
      last = 0;
    }
  };
  requestAnimationFrame(tick);
}
