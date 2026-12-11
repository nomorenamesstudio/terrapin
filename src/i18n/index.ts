// A tiny in-house i18n layer. No dependencies: production stays English, a dev/test
// build can force a locale with ?lang=xx so missing copy is easy to spot, and another
// language is added by dropping a Partial<typeof en> dictionary into LOCALES.
import { en, type Dictionary, type EnDict, type MessageKey, type PluralKey } from './en';

export type { Dictionary, MessageKey, PluralKey };

// Read through an optional object so a non-Vite runner (Playwright's TS loader) that
// has no import.meta.env cannot crash while importing regions or the game modules.
const env: { DEV?: boolean; MODE?: string } | undefined = import.meta.env;
const isDevBuild = env?.DEV === true || env?.MODE === 'test';

function resolveLocale(): string {
  if (!isDevBuild || typeof location === 'undefined') return 'en';
  const lang = new URLSearchParams(location.search).get('lang');
  return lang !== null && /^[a-z]{2}(-[A-Za-z]{2,})?$/.test(lang) ? lang : 'en';
}

/** The page locale. Production is always English; dev/test may force one. */
export const locale = resolveLocale();

/** The pseudo-locale wraps every t() string, so unextracted copy stands out. */
export const pseudo = isDevBuild && locale === 'xx';

const LOCALES: Record<string, Dictionary> = { en };

if (typeof document !== 'undefined') document.documentElement.lang = locale;

function message(key: keyof EnDict): string | { one: string; other: string } {
  const value = (LOCALES[locale]?.[key] ?? en[key]) as string | { one: string; other: string };
  return value;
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

// Codes Intl.DisplayNames cannot take, or that need the game's own name. English uses
// the world.json / EXTRA_LABEL name through `fallback`, so its output never changes.
const X_NAMES: Record<string, string> = {
  'X-USG': 'US Naval Base Guantanamo Bay',
  'X-BRI': 'Brazilian Island',
  'X-KAS': 'Siachen Glacier',
  'X-KAB': 'Baikonur Cosmodrome',
  'X-SPI': 'Southern Patagonian Ice Field',
  'X-BRT': 'Bir Tawil',
  'X-IOA': 'Indian Ocean Territories',
  'X-CSI': 'Coral Sea Islands',
  'X-PGA': 'Spratly Islands',
  'X-CLP': 'Clipperton Island',
  'X-ATC': 'Ashmore and Cartier Islands',
  'X-BJN': 'Bajo Nuevo Bank (Petrel Islands)',
  'X-SER': 'Serranilla Bank',
  'X-SCR': 'Scarborough Reef',
};
const EXTRA_NAMES: Record<string, string> = {
  VA: 'Vatican City',
  PS: 'Palestine',
  XK: 'Kosovo',
  TW: 'Taiwan',
};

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
 * A country's name. English (and the pseudo-locale) keep today's world.json name /
 * EXTRA_LABEL exactly; other locales ask Intl for ISO codes and fall back to the
 * dictionary for X-* places Intl cannot name.
 */
export function countryName(code: string, fallback: string): string {
  if (locale === 'en' || pseudo) return EXTRA_NAMES[code] ?? X_NAMES[code] ?? fallback;
  if (X_NAMES[code]) return X_NAMES[code];
  if (/^[A-Z]{2}$/.test(code)) {
    const names = regionNames();
    const name = names?.of(code);
    // Intl returns a localized "unknown region" label for ZZ-like codes.
    if (name && name !== code && name !== names?.of('ZZ')) return name;
  }
  return EXTRA_NAMES[code] ?? fallback;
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
