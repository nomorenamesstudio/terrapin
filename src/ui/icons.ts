// Only the Phosphor SVGs the UI uses are imported, inlined by Vite at build time.
import play from '@phosphor-icons/core/assets/fill/play-fill.svg?raw';
import again from '@phosphor-icons/core/assets/bold/arrow-counter-clockwise-bold.svg?raw';
import share from '@phosphor-icons/core/assets/bold/export-bold.svg?raw';
import replay from '@phosphor-icons/core/assets/bold/play-circle-bold.svg?raw';
import stop from '@phosphor-icons/core/assets/bold/stop-bold.svg?raw';
import easy from '@phosphor-icons/core/assets/bold/smiley-bold.svg?raw';
import medium from '@phosphor-icons/core/assets/bold/smiley-melting-bold.svg?raw';
import hard from '@phosphor-icons/core/assets/bold/smiley-x-eyes-bold.svg?raw';
import settings from '@phosphor-icons/core/assets/bold/gear-six-bold.svg?raw';
import back from '@phosphor-icons/core/assets/bold/arrow-left-bold.svg?raw';
import system from '@phosphor-icons/core/assets/bold/desktop-bold.svg?raw';
import light from '@phosphor-icons/core/assets/bold/sun-bold.svg?raw';
import dark from '@phosphor-icons/core/assets/bold/moon-bold.svg?raw';
import atlas from '@phosphor-icons/core/assets/bold/globe-bold.svg?raw';
import lowpoly from '@phosphor-icons/core/assets/bold/polygon-bold.svg?raw';
import grains from '@phosphor-icons/core/assets/bold/grains-bold.svg?raw';
import timer from '@phosphor-icons/core/assets/bold/timer-bold.svg?raw';
import practice from '@phosphor-icons/core/assets/bold/graduation-cap-bold.svg?raw';
import zen from '@phosphor-icons/core/assets/bold/leaf-bold.svg?raw';
import region from '@phosphor-icons/core/assets/bold/caret-down-bold.svg?raw';
import hint from '@phosphor-icons/core/assets/bold/lightbulb-bold.svg?raw';
import stats from '@phosphor-icons/core/assets/bold/chart-line-up-bold.svg?raw';

export type IconName =
  | 'play'
  | 'again'
  | 'share'
  | 'replay'
  | 'stop'
  | 'easy'
  | 'medium'
  | 'hard'
  | 'settings'
  | 'back'
  | 'system'
  | 'light'
  | 'dark'
  | 'atlas'
  | 'lowpoly'
  | 'cork'
  | 'timer'
  | 'practice'
  | 'zen'
  | 'region'
  | 'hint'
  | 'stats';

const SVGS: Record<IconName, string> = {
  play,
  again,
  share,
  replay,
  stop,
  easy,
  medium,
  hard,
  settings,
  back,
  system,
  light,
  dark,
  atlas,
  lowpoly,
  cork: grains,
  timer,
  practice,
  zen,
  region,
  hint,
  stats,
};

/** The SVG source with the shared class; static, never user data. */
export function icon(name: IconName): string {
  return SVGS[name].replace('<svg ', '<svg class="ph" aria-hidden="true" focusable="false" ');
}
