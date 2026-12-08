// Only the Phosphor SVGs the UI uses are imported, inlined by Vite at build time.
import play from '@phosphor-icons/core/assets/fill/play-fill.svg?raw';
import again from '@phosphor-icons/core/assets/bold/arrow-counter-clockwise-bold.svg?raw';
import share from '@phosphor-icons/core/assets/bold/export-bold.svg?raw';
import replay from '@phosphor-icons/core/assets/bold/play-circle-bold.svg?raw';
import stop from '@phosphor-icons/core/assets/bold/stop-bold.svg?raw';
import easy from '@phosphor-icons/core/assets/bold/smiley-bold.svg?raw';
import medium from '@phosphor-icons/core/assets/bold/smiley-melting-bold.svg?raw';
import hard from '@phosphor-icons/core/assets/bold/smiley-x-eyes-bold.svg?raw';

export type IconName = 'play' | 'again' | 'share' | 'replay' | 'stop' | 'easy' | 'medium' | 'hard';

const SVGS: Record<IconName, string> = { play, again, share, replay, stop, easy, medium, hard };

/** The SVG source with the shared class; static, never user data. */
export function icon(name: IconName): string {
  return SVGS[name].replace('<svg ', '<svg class="ph" aria-hidden="true" focusable="false" ');
}
