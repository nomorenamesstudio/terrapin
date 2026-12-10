/**
 * Give the browser one frame to paint between heavy synchronous setup steps, so the
 * loading screen keeps moving while the Cork globe is built.
 */
export function setupStep(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}
