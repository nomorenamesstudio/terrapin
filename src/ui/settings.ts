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
import {
  autoLanguage,
  countryName,
  LANGUAGE_NAMES,
  LANG_CHOICES,
  t,
  type LangChoice,
} from '../i18n';
import { createCredit } from './credit';
import { icon } from './icons';

const THEME_LABEL: Record<ThemeChoice, string> = {
  system: t('theme.system'),
  light: t('theme.light'),
  dark: t('theme.dark'),
};
const THEME_ICON: Record<ThemeChoice, 'system' | 'light' | 'dark'> = {
  system: 'system',
  light: 'light',
  dark: 'dark',
};
const STYLE_LABEL: Record<GlobeStyle, string> = {
  atlas: t('style.atlas'),
  lowpoly: t('style.lowpoly'),
  cork: t('style.cork'),
};
const STYLE_ICON: Record<GlobeStyle, 'atlas' | 'lowpoly' | 'cork'> = {
  atlas: 'atlas',
  lowpoly: 'lowpoly',
  cork: 'cork',
};
const STYLE_HINT: Record<GlobeStyle, string> = {
  atlas: t('settings.styleHint.atlas'),
  lowpoly: t('settings.styleHint.lowpoly'),
  cork: t('settings.styleHint.cork'),
};

const RETICLE_LABEL: Record<ReticleChoice, string> = {
  dot: t('reticle.dot'),
  laser: t('reticle.laser'),
  crosshair: t('reticle.crosshair'),
  shadow: t('reticle.shadow'),
};

export function createSettingsScreen(opts: {
  reticle: ReticleChoice;
  onReticle(choice: ReticleChoice): void;
  theme: ThemeChoice;
  style: GlobeStyle;
  extras: ExtraCode[];
  crimea: CrimeaChoice;
  language: LangChoice;
  onLanguage(choice: LangChoice): void;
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
        <button id="btn-settings-back" class="back" type="button" aria-label="${t('aria.backToStart')}">${icon('back')}<span>${t('common.back')}</span></button>
        <h1 id="settings-title">${t('settings.title')}</h1>
      </header>
      <section class="settings-group" aria-labelledby="settings-language-label">
        <h2 id="settings-language-label">${t('settings.language')}</h2>
        <div id="settings-language" class="choices language-choices" role="group" aria-labelledby="settings-language-label">
          ${LANG_CHOICES.map(
            (choice) =>
              `<button type="button" data-language="${choice}" data-native-language>${choice === 'auto' ? `${t('language.auto')} (${LANGUAGE_NAMES[autoLanguage()]})` : LANGUAGE_NAMES[choice]}</button>`,
          ).join('')}
        </div>
      </section>
      <section class="settings-group" aria-labelledby="settings-theme-label">
        <h2 id="settings-theme-label">${t('settings.theme')}</h2>
        <div id="settings-theme" class="choices" role="group" aria-labelledby="settings-theme-label">
          ${THEME_CHOICES.map(
            (theme) =>
              `<button type="button" data-theme="${theme}">${icon(THEME_ICON[theme])}<span>${THEME_LABEL[theme]}</span></button>`,
          ).join('')}
        </div>
        <p class="settings-hint">${t('settings.themeHint')}</p>
      </section>
      <section class="settings-group" aria-labelledby="settings-style-label">
        <h2 id="settings-style-label">${t('settings.globeStyle')}</h2>
        <div id="settings-style" class="choices" role="group" aria-labelledby="settings-style-label">
          ${GLOBE_STYLES.map(
            (style) =>
              `<button type="button" data-style="${style}">${icon(STYLE_ICON[style])}<span>${STYLE_LABEL[style]}</span></button>`,
          ).join('')}
        </div>
        <p id="settings-style-hint" class="settings-hint"></p>
      </section>
      <section class="settings-group" aria-labelledby="settings-aim-label">
        <h2 id="settings-aim-label">${t('settings.aim')}</h2>
        <div id="settings-aim" class="choices" role="group" aria-labelledby="settings-aim-label">
          ${RETICLES.map((r) => `<button type="button" data-reticle="${r}"><span class="aim-sample" data-r="${r}" aria-hidden="true"><i></i></span><span>${RETICLE_LABEL[r]}</span></button>`).join('')}
        </div>
        <p class="settings-hint">${t('settings.aimHint')}</p>
      </section>
      <section class="settings-group" aria-labelledby="settings-world-label">
        <h2 id="settings-world-label">${t('settings.worldView')}</h2>
        <p>${t('settings.worldP')}</p>
        <h3 id="settings-sovereign-label">${t('settings.sovereign')}</h3>
        <p class="settings-hint">${t('settings.sovereignHint')}</p>
        <div id="settings-extras" class="check-list" role="group" aria-labelledby="settings-sovereign-label">
          ${EXTRA_CODES.map(
            (code) =>
              `<label><input type="checkbox" value="${code}" /><img class="opt-flag" src="flags/${code.toLowerCase()}.svg" alt="" width="24" height="18" /><span data-country-label>${countryName(code, EXTRA_LABEL[code])}</span></label>`,
          ).join('')}
        </div>
        <h3 id="settings-crimea-label">${t('settings.crimea')}</h3>
        <div id="settings-crimea" class="check-list" role="radiogroup" aria-labelledby="settings-crimea-label">
          <label><input type="radio" name="crimea" value="ukraine" /><img class="opt-flag" src="flags/ua.svg" alt="" width="24" height="18" /><span data-country-label>${countryName('UA', 'Ukraine')}</span></label>
          <label><input type="radio" name="crimea" value="russia" /><img class="opt-flag" src="flags/ru.svg" alt="" width="24" height="18" /><span data-country-label>${countryName('RU', 'Russia')}</span></label>
        </div>
        <h3>${t('settings.disputed')}</h3>
        <ul class="exceptions">
          <li>${t('settings.exception.crimea')}</li>
          <li>${t('settings.exception.golan')}</li>
          <li>${t('settings.exception.cyprus')}</li>
          <li>${t('settings.exception.sahara')}</li>
          <li>${t('settings.exception.somaliland')}</li>
          <li>${t('settings.exception.kashmir')}</li>
        </ul>
      </section>
      <section class="settings-group" aria-labelledby="settings-map-label">
        <h2 id="settings-map-label">${t('settings.aboutMap')}</h2>
        <p>${t('settings.aboutMapP')}</p>
        <ul class="sources">
          <li><strong>${t('settings.source.naturalEarth.name')}</strong> ${t('settings.source.naturalEarth.desc')}</li>
          <li><strong>${t('settings.source.noaa.name')}</strong> ${t('settings.source.noaa.desc')}</li>
          <li><strong>${t('settings.source.nasa.name')}</strong> ${t('settings.source.nasa.desc')}</li>
        </ul>
      </section>
      <section class="settings-group" aria-labelledby="settings-credits-label">
        <h2 id="settings-credits-label">${t('settings.credits')}</h2>
        <ul class="sources">
          <li><strong>${t('settings.credit.flags')}</strong> ${t('settings.credit.flagsDesc')} <strong>${t('settings.credit.icons')}</strong> ${t('settings.credit.iconsDesc')}</li>
          <li><strong>${t('settings.credit.fonts1')}</strong> ${t('settings.credit.and')} <strong>${t('settings.credit.fonts2')}</strong> ${t('settings.credit.fontsDesc')}</li>
        </ul>
      </section>
    </div>`;
  document.body.append(el);
  el.querySelector('.settings-sheet')!.append(createCredit('settings-credit'));

  const languageGroup = el.querySelector<HTMLElement>('#settings-language')!;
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
    for (const b of languageGroup.querySelectorAll<HTMLElement>('button'))
      b.setAttribute('aria-pressed', String(b.dataset.language === opts.language));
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

  languageGroup.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('button[data-language]');
    if (!btn) return;
    opts.language = btn.dataset.language as LangChoice;
    paint();
    opts.onLanguage(opts.language);
  });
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
