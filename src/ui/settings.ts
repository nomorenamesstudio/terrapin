// Settings: its own screen over the menu, opened by the cog. Theme and globe style are
// pills; the map sources and the country/border rule are plain text. The studio credit
// is shared with the start screen.
import {
  GLOBE_STYLES,
  RETICLES,
  type ReticleChoice,
  THEME_CHOICES,
  type GlobeStyle,
  type ThemeChoice,
} from '../settings';
import { EXTRA_CODES, EXTRA_LABEL, type CrimeaChoice, type ExtraCode } from '../worldview';
import { createCredit } from './credit';
import { icon } from './icons';

const THEME_LABEL: Record<ThemeChoice, string> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
};
const THEME_ICON: Record<ThemeChoice, 'system' | 'light' | 'dark'> = {
  system: 'system',
  light: 'light',
  dark: 'dark',
};
const STYLE_LABEL: Record<GlobeStyle, string> = {
  atlas: 'Atlas',
  lowpoly: 'Low-poly',
  cork: 'Cork',
};
const STYLE_ICON: Record<GlobeStyle, 'atlas' | 'lowpoly' | 'cork'> = {
  atlas: 'atlas',
  lowpoly: 'lowpoly',
  cork: 'cork',
};
const STYLE_HINT: Record<GlobeStyle, string> = {
  atlas: 'Painted terrain, borders and coastlines.',
  lowpoly: 'Flat faceted colours with soft light, like the loader.',
  cork: 'Carved cork relief and a painterly fill, like Zen.',
};

const RETICLE_LABEL: Record<ReticleChoice, string> = {
  dot: 'Dot',
  laser: 'Laser',
  crosshair: 'Crosshair',
  shadow: 'Shadow',
};

export function createSettingsScreen(opts: {
  reticle: ReticleChoice;
  onReticle(choice: ReticleChoice): void;
  theme: ThemeChoice;
  style: GlobeStyle;
  extras: ExtraCode[];
  crimea: CrimeaChoice;
  onTheme(choice: ThemeChoice): void;
  onStyle(style: GlobeStyle): void;
  onExtras(extras: ExtraCode[]): void;
  onCrimea(choice: CrimeaChoice): void;
}): { open(): void; close(): void; setStyle(style: GlobeStyle, note?: string): void } {
  const el = document.createElement('div');
  el.id = 'settings-screen';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'settings-title');
  el.innerHTML = `
    <div class="settings-sheet">
      <header class="settings-head">
        <button id="btn-settings-back" class="back" type="button" aria-label="Back to start">${icon('back')}<span>Back</span></button>
        <h1 id="settings-title">Settings</h1>
      </header>
      <section class="settings-group" aria-labelledby="settings-theme-label">
        <h2 id="settings-theme-label">Theme</h2>
        <div id="settings-theme" class="choices" role="group" aria-labelledby="settings-theme-label">
          ${THEME_CHOICES.map(
            (theme) =>
              `<button type="button" data-theme="${theme}">${icon(THEME_ICON[theme])}<span>${THEME_LABEL[theme]}</span></button>`,
          ).join('')}
        </div>
        <p class="settings-hint">System follows your device's light or dark setting.</p>
      </section>
      <section class="settings-group" aria-labelledby="settings-style-label">
        <h2 id="settings-style-label">Globe style</h2>
        <div id="settings-style" class="choices" role="group" aria-labelledby="settings-style-label">
          ${GLOBE_STYLES.map(
            (style) =>
              `<button type="button" data-style="${style}">${icon(STYLE_ICON[style])}<span>${STYLE_LABEL[style]}</span></button>`,
          ).join('')}
        </div>
        <p id="settings-style-hint" class="settings-hint"></p>
      </section>
      <section class="settings-group" aria-labelledby="settings-aim-label">
        <h2 id="settings-aim-label">Aim</h2>
        <div id="settings-aim" class="choices" role="group" aria-labelledby="settings-aim-label">
          ${RETICLES.map((r) => `<button type="button" data-reticle="${r}"><span class="aim-sample" data-r="${r}" aria-hidden="true"><i></i></span><span>${RETICLE_LABEL[r]}</span></button>`).join('')}
        </div>
        <p class="settings-hint">What marks the spot under the flag.</p>
      </section>
      <section class="settings-group" aria-labelledby="settings-world-label">
        <h2 id="settings-world-label">World view</h2>
        <p>Terrapin is a game about maps, not about politics. Borders are contested in many places, and nothing here is meant to take a side or to offend anyone. These are simply the choices that make the game playable, and World view lets you set it up your own way.</p>
        <h3 id="settings-sovereign-label">Sovereign areas</h3>
        <p class="settings-hint">All four are on by default. A place you switch off has no flag of its own and counts as part of another country: Vatican City as Italy, Palestine as Israel, Kosovo as Serbia, Taiwan as China.</p>
        <div id="settings-extras" class="check-list" role="group" aria-labelledby="settings-sovereign-label">
          ${EXTRA_CODES.map(
            (code) =>
              `<label><input type="checkbox" value="${code}" /><img class="opt-flag" src="flags/${code.toLowerCase()}.svg" alt="" width="24" height="18" /><span>${EXTRA_LABEL[code]}</span></label>`,
          ).join('')}
        </div>
        <h3 id="settings-crimea-label">Crimea</h3>
        <div id="settings-crimea" class="check-list" role="radiogroup" aria-labelledby="settings-crimea-label">
          <label><input type="radio" name="crimea" value="ukraine" /><img class="opt-flag" src="flags/ua.svg" alt="" width="24" height="18" /><span>Ukraine</span></label>
          <label><input type="radio" name="crimea" value="russia" /><img class="opt-flag" src="flags/ru.svg" alt="" width="24" height="18" /><span>Russia</span></label>
        </div>
        <h3>How the disputed places are drawn</h3>
        <ul class="exceptions">
          <li>Crimea is drawn as Ukraine, or as Russia when you choose it above.</li>
          <li>The Golan Heights are drawn as Syria; East Jerusalem as Palestine and West Jerusalem as Israel.</li>
          <li>Cyprus is drawn as the whole island; northern Cyprus is not separate.</li>
          <li>Western Sahara is drawn as its own territory, not as part of Morocco.</li>
          <li>Somaliland is drawn as part of Somalia.</li>
          <li>Kashmir is left as Natural Earth draws it.</li>
        </ul>
      </section>
      <section class="settings-group" aria-labelledby="settings-map-label">
        <h2 id="settings-map-label">About the map</h2>
        <p>Atlas paints the globe with satellite terrain, Low-poly follows the loader, and Cork uses the same carved NOAA relief as Zen.</p>
        <ul class="sources">
          <li><strong>Natural Earth 5.1.2</strong> for country shapes, borders and coastlines.</li>
          <li><strong>NOAA ETOPO 2022</strong> (public domain) for the Zen and Cork relief and bathymetry, exaggerated so mountains read.</li>
          <li><strong>NASA Blue Marble</strong> (public domain) for the painted terrain and ocean, and the painterly coat the Zen and Cork globes reveal.</li>
        </ul>
      </section>
      <section class="settings-group" aria-labelledby="settings-credits-label">
        <h2 id="settings-credits-label">Credits</h2>
        <ul class="sources">
          <li><strong>flag-icons</strong> for the flags, <strong>Phosphor</strong> for the icons.</li>
          <li><strong>Fraunces</strong> and <strong>Figtree</strong> for the type, served by the app.</li>
        </ul>
      </section>
    </div>`;
  document.body.append(el);
  el.querySelector('.settings-sheet')!.append(createCredit('settings-credit'));

  const themeGroup = el.querySelector<HTMLElement>('#settings-theme')!;
  const styleGroup = el.querySelector<HTMLElement>('#settings-style')!;
  const styleHint = el.querySelector<HTMLElement>('#settings-style-hint')!;
  const aimGroup = el.querySelector<HTMLElement>('#settings-aim')!;
  const extrasGroup = el.querySelector<HTMLElement>('#settings-extras')!;
  const crimeaGroup = el.querySelector<HTMLElement>('#settings-crimea')!;
  const back = el.querySelector<HTMLButtonElement>('#btn-settings-back')!;
  const startScreen = document.querySelector<HTMLElement>('#start-screen');
  let styleNote: string | null = null;

  const paint = (): void => {
    for (const b of themeGroup.querySelectorAll<HTMLElement>('button'))
      b.setAttribute('aria-pressed', String(b.dataset.theme === opts.theme));
    for (const b of aimGroup.querySelectorAll<HTMLElement>('button'))
      b.setAttribute('aria-pressed', String(b.dataset.reticle === opts.reticle));
    for (const b of styleGroup.querySelectorAll<HTMLElement>('button'))
      b.setAttribute('aria-pressed', String(b.dataset.style === opts.style));
    styleHint.textContent = styleNote ?? STYLE_HINT[opts.style];
    for (const input of extrasGroup.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
      input.checked = opts.extras.includes(input.value as ExtraCode);
    for (const input of crimeaGroup.querySelectorAll<HTMLInputElement>('input[type="radio"]'))
      input.checked = input.value === opts.crimea;
  };
  paint();

  themeGroup.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('button[data-theme]');
    if (!btn) return;
    opts.theme = btn.dataset.theme as ThemeChoice;
    paint();
    opts.onTheme(opts.theme);
  });
  styleGroup.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('button[data-style]');
    if (!btn) return;
    opts.style = btn.dataset.style as GlobeStyle;
    styleNote = null;
    paint();
    opts.onStyle(opts.style);
  });
  aimGroup.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('button[data-reticle]');
    if (!btn) return;
    opts.reticle = btn.dataset.reticle as ReticleChoice;
    paint();
    opts.onReticle(opts.reticle);
  });
  extrasGroup.addEventListener('change', () => {
    opts.extras = [...extrasGroup.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
      .filter((input) => input.checked)
      .map((input) => input.value as ExtraCode);
    paint();
    opts.onExtras([...opts.extras]);
  });
  crimeaGroup.addEventListener('change', () => {
    const chosen = [...crimeaGroup.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(
      (input) => input.checked,
    );
    if (!chosen) return;
    opts.crimea = chosen.value as CrimeaChoice;
    paint();
    opts.onCrimea(opts.crimea);
  });
  back.addEventListener('click', () => close());
  el.addEventListener('pointerdown', (e) => e.stopPropagation());

  let previouslyFocused: HTMLElement | null = null;

  const focusables = (): HTMLElement[] =>
    [...el.querySelectorAll<HTMLElement>('button, a[href]')].filter(
      (node) => !node.hasAttribute('disabled') && node.offsetParent !== null,
    );

  function close(): void {
    if (el.hidden) return;
    el.hidden = true;
    if (startScreen) startScreen.inert = false;
    (previouslyFocused ?? document.querySelector<HTMLElement>('#btn-settings'))?.focus();
  }

  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== 'Tab') return;
    const list = focusables();
    if (list.length === 0) return;
    const first = list[0];
    const last = list[list.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });

  // Escape must close even after a tap on a non-focusable part of the screen.
  document.addEventListener('keydown', (e) => {
    if (el.hidden || e.key !== 'Escape') return;
    e.preventDefault();
    close();
  });

  return {
    open(): void {
      if (!el.hidden) return;
      previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      el.hidden = false;
      if (startScreen) startScreen.inert = true;
      paint();
      back.focus();
    },
    close,
    setStyle(style: GlobeStyle, note?: string): void {
      opts.style = style;
      styleNote = note ?? null;
      paint();
    },
  };
}
