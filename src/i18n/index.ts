// A tiny in-house i18n layer. No dependencies: production follows `terrapin.lang`
// (Auto by default), a dev/test build can force a locale with ?lang=xx so missing copy
// is easy to spot, and another language is added by dropping a Dictionary into LOCALES.
import { de } from './de';
import { en, type Dictionary, type EnDict, type MessageKey, type PluralForms, type PluralKey } from './en';
import { es } from './es';
import { fr } from './fr';
import { hu } from './hu';

export type { Dictionary, MessageKey, PluralKey };

export type Lang = 'en' | 'de' | 'es' | 'hu' | 'fr';
export type LangChoice = 'auto' | Lang;

const SUPPORTED: readonly Lang[] = ['en', 'de', 'es', 'hu', 'fr'];
export const LANG_CHOICES: readonly LangChoice[] = ['auto', ...SUPPORTED];
export const LANGUAGE_NAMES: Record<Lang, string> = {
  en: 'English',
  de: 'Deutsch',
  es: 'Español',
  hu: 'Magyar',
  fr: 'Français',
};
export const LANG_KEY = 'terrapin.lang';

// Read through an optional object so a non-Vite runner (Playwright's TS loader) that
// has no import.meta.env cannot crash while importing regions or the game modules.
const env: { DEV?: boolean; MODE?: string } | undefined = import.meta.env;
const isDevBuild = env?.DEV === true || env?.MODE === 'test';

const isLang = (value: unknown): value is Lang =>
  SUPPORTED.includes(value as Lang);

export function parseLangChoice(value: unknown): LangChoice {
  return value === 'auto' || isLang(value) ? value : 'auto';
}

function read(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function loadLangChoice(): LangChoice {
  return parseLangChoice(read(LANG_KEY));
}

export function saveLangChoice(choice: LangChoice): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LANG_KEY, choice);
  } catch {
    // a blocked store simply keeps the current language for this visit
  }
}

/** The language Auto resolves to: the first navigator language we ship, else English. */
export function autoLanguage(): Lang {
  if (typeof navigator === 'undefined') return 'en';
  const tags = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const tag of tags) {
    const primary = String(tag).toLowerCase().split('-')[0];
    if (isLang(primary)) return primary;
  }
  return 'en';
}

export function languageForChoice(choice: LangChoice): Lang {
  return choice === 'auto' ? autoLanguage() : choice;
}

function resolveLocale(): string {
  if (isDevBuild && typeof location !== 'undefined') {
    const lang = new URLSearchParams(location.search).get('lang');
    if (lang !== null) {
      const primary = lang.toLowerCase().split('-')[0];
      if (primary === 'xx') return 'xx';
      return isLang(primary) ? primary : 'en';
    }
  }
  return languageForChoice(loadLangChoice());
}

/** The page locale. Production follows terrapin.lang (default Auto); dev/test can force one. */
export const locale = resolveLocale();

/** The concrete language the page is showing (the pseudo-locale is English data). */
export const resolvedLanguage: Lang = locale === 'xx' ? 'en' : (locale as Lang);

/** The pseudo-locale wraps every t() string, so unextracted copy stands out. */
export const pseudo = isDevBuild && locale === 'xx';

const LOCALES: Record<string, Dictionary> = { en, de, es, hu, fr };

if (typeof document !== 'undefined') document.documentElement.lang = locale;

function message(key: keyof EnDict): string | PluralForms {
  return (LOCALES[locale]?.[key] ?? en[key]) as string | PluralForms;
}

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

function wrap(text: string): string {
  return pseudo ? `\u27e6${text}\u27e7` : text;
}

/** An English-tracked message with `{name}` placeholders. */
export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  return wrap(interpolate(message(key) as string, vars));
}

const pluralRules = new Intl.PluralRules(locale);

/** A dictionary entry such as `{ one: '{n} flag', other: '{n} flags' }`. */
export function plural(key: PluralKey, n: number): string {
  const value = message(key);
  const forms = typeof value === 'string' ? { other: value } : (value as Record<string, string>);
  const template = forms[pluralRules.select(n)] ?? forms.other ?? '';
  return wrap(interpolate(template, { n }));
}

const numberFormat = new Intl.NumberFormat(locale);
const plainNumberFormat = new Intl.NumberFormat(locale, { useGrouping: false });
const twoDigitFormat = new Intl.NumberFormat(locale, {
  minimumIntegerDigits: 2,
  useGrouping: false,
});

export function fmtNumber(n: number): string {
  return numberFormat.format(n);
}

/** m:ss.t, exactly as the game has always shown it in English. */
export function fmtTime(ms: number): string {
  const t = Math.max(0, ms);
  const m = Math.floor(t / 60000);
  const s = Math.floor((t % 60000) / 1000);
  const tenth = Math.floor((t % 1000) / 100);
  return `${plainNumberFormat.format(m)}:${twoDigitFormat.format(s)}.${plainNumberFormat.format(tenth)}`;
}

export function fmtDate(value: Date | number): string {
  return new Intl.DateTimeFormat(locale).format(value);
}

let displayNames: Intl.DisplayNames | null | undefined;
function regionNames(): Intl.DisplayNames | null {
  if (displayNames === undefined) {
    try {
      displayNames = new Intl.DisplayNames(locale, { type: 'region' });
    } catch {
      displayNames = null;
    }
  }
  return displayNames;
}

/**
 * A country's name. Dictionary entries cover the X-* places and the four extras in
 * every language; English keeps today's world.json / EXTRA_LABEL name via `fallback`.
 * Other ISO codes ask Intl.DisplayNames.
 */
export function countryName(code: string, fallback: string): string {
  const key = `country.${code}` as keyof EnDict;
  const named = LOCALES[locale]?.[key] ?? en[key];
  if (typeof named === 'string') return named;
  if (locale === 'en' || pseudo) return fallback;
  if (/^[A-Z]{2}$/.test(code)) {
    const names = regionNames();
    const name = names?.of(code);
    // Intl returns a localized "unknown region" label for ZZ-like codes.
    if (name && name !== code && name !== names?.of('ZZ')) return name;
  }
  return fallback;
}

/** Replace the static English copy in index.html at startup. */
export function applyStaticText(): void {
  if (typeof document === 'undefined') return;
  document.title = t('meta.title');
  const setContent = (selector: string, key: MessageKey): void => {
    document.querySelector(selector)?.setAttribute('content', t(key));
  };
  setContent('meta[name="description"]', 'meta.description');
  setContent('meta[property="og:title"]', 'meta.title');
  setContent('meta[property="og:description"]', 'meta.ogDescription');
  setContent('meta[name="twitter:title"]', 'meta.title');
  setContent('meta[name="twitter:description"]', 'meta.description');
  const lines: MessageKey[] = [
    'loader.waking',
    'loader.sharpening',
    'loader.ironing',
    'loader.unrolling',
    'loader.looking',
  ];
  document
    .querySelectorAll<HTMLElement>('#loader .loader-lines span')
    .forEach((span, i) => (span.textContent = t(lines[i] ?? 'loader.looking')));
  const messageEl = document.querySelector<HTMLElement>('#loader-message');
  if (messageEl) messageEl.textContent = t('loader.message');
}
