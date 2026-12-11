import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatTime } from '../src/game/run';
import { de } from '../src/i18n/de';
import { en } from '../src/i18n/en';
import { es } from '../src/i18n/es';
import { fr } from '../src/i18n/fr';
import { hu } from '../src/i18n/hu';

type I18n = typeof import('../src/i18n');

type LoadOptions = { saved?: string; languages?: string[] };

/** Load the module fresh with a forced ?lang= search and a fake device language. */
async function load(search = '', opts: LoadOptions = {}): Promise<I18n> {
  vi.resetModules();
  vi.stubGlobal('location', { search });
  const languages = opts.languages ?? ['en-US'];
  vi.stubGlobal('navigator', { languages, language: languages[0] });
  const saved = opts.saved ?? null;
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => (key === 'terrapin.lang' ? saved : null),
    setItem: () => {},
    removeItem: () => {},
  });
  return import('../src/i18n');
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const placeholders = (value: string): string[] =>
  [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

describe('English dictionary', () => {
  it('has a non-empty value for every key, and plurals carry one and other', () => {
    const entries = Object.entries(en);
    expect(entries.length).toBeGreaterThan(180);
    for (const [key, value] of entries) {
      if (typeof value === 'string') {
        expect(value.length, key).toBeGreaterThan(0);
      } else {
        expect(typeof value.one, key).toBe('string');
        expect(typeof value.other, key).toBe('string');
        expect(value.one.length, key).toBeGreaterThan(0);
        expect(value.other.length, key).toBeGreaterThan(0);
      }
    }
  });

  it('exposes the copy the screens use', () => {
    for (const key of [
      'mode.practice',
      'mode.zen',
      'mode.speedrun',
      'level.easy',
      'start.start',
      'end.playAgain',
      'share.title',
      'settings.title',
      'settings.language',
      'stats.title',
      'zen.endTitle',
      'country.X-SCR',
    ] as const)
      expect(en[key]).toBeTypeOf('string');
  });
});

describe('dictionary parity', () => {
  const dictionaries = { de, es, hu, fr };

  for (const [lang, dictionary] of Object.entries(dictionaries)) {
    it(`${lang} has every English key, the right plural categories, and matching placeholders`, () => {
      const entries = Object.entries(en) as [string, unknown][];
      const missing = entries.filter(([key]) => !(key in dictionary)).map(([key]) => key);
      expect(missing, `${lang} missing keys`).toEqual([]);

      const categories = new Intl.PluralRules(lang).resolvedOptions().pluralCategories;
      const dict = dictionary as Record<string, unknown>;
      for (const [key, english] of entries) {
        const translated = dict[key];
        if (typeof english === 'string') {
          expect(typeof translated, `${lang} ${key}`).toBe('string');
          expect((translated as string).length, `${lang} ${key}`).toBeGreaterThan(0);
          expect(placeholders(translated as string), `${lang} ${key} placeholders`).toEqual(
            placeholders(english),
          );
        } else {
          expect(typeof translated, `${lang} ${key}`).toBe('object');
          const forms = translated as Record<string, string>;
          for (const category of categories) {
            expect(typeof forms[category], `${lang} ${key} needs ${category}`).toBe('string');
            expect(forms[category].length, `${lang} ${key} ${category}`).toBeGreaterThan(0);
          }
          const all = (formsObject: object): string[] =>
            [...new Set(Object.values(formsObject).flatMap((form) => placeholders(form)))].sort();
          expect(all(forms), `${lang} ${key} placeholders`).toEqual(all(english as object));
        }
      }
    });
  }
});

describe('t()', () => {
  it('interpolates {name} variables', async () => {
    const { t } = await load();
    expect(t('hud.miss', { name: 'France', penalty: 2 })).toBe('Miss: France (+2 s)');
    expect(t('hud.missNoPenalty', { name: 'France' })).toBe('Miss: France');
    expect(t('start.best', { time: '1:01.2' })).toBe('Best 1:01.2.');
  });

  it('leaves unknown placeholders alone rather than printing undefined', async () => {
    const { t } = await load();
    expect(t('start.best')).toBe('Best {time}.');
  });

  it('translates through the forced locale', async () => {
    const { t } = await load('?lang=de');
    expect(t('start.start')).toBe('Los');
    expect(t('hud.hints')).toBe('Tipps');
  });

  it('falls back to English for an unsupported forced locale', async () => {
    const { locale, t } = await load('?lang=it');
    expect(locale).toBe('en');
    expect(t('start.start')).toBe('Start');
  });
});

describe('plural()', () => {
  it('picks the English one/other form', async () => {
    const { plural } = await load();
    expect(plural('end.flags', 1)).toBe('1 flag');
    expect(plural('end.flags', 2)).toBe('2 flags');
    expect(plural('end.miss', 1)).toBe('1 miss');
    expect(plural('end.miss', 5)).toBe('5 misses');
    expect(plural('zen.flagsPlaced', 1)).toBe('1 flag placed');
  });

  it('uses Intl.PluralRules and the translated forms', async () => {
    const { plural } = await load('?lang=fr');
    expect(plural('end.flags', 1)).toBe('1 drapeau');
    expect(plural('end.flags', 2)).toBe('2 drapeaux');
    expect(plural('end.flags', 1_000_000)).toBe('1000000 de drapeaux');
  });
});

describe('locale resolution', () => {
  it('defaults to Auto and follows the first matching navigator language', async () => {
    const { locale, resolvedLanguage } = await load('', { languages: ['hu-HU', 'en-US'] });
    expect(locale).toBe('hu');
    expect(resolvedLanguage).toBe('hu');
  });

  it('skips unsupported navigator languages', async () => {
    const { locale } = await load('', { languages: ['pt-BR', 'fr-CA'] });
    expect(locale).toBe('fr');
  });

  it('falls back to English when nothing matches', async () => {
    const { locale } = await load('', { languages: ['pt-BR'] });
    expect(locale).toBe('en');
  });

  it('uses a saved language over the device languages', async () => {
    const { locale, t } = await load('', { saved: 'es', languages: ['de-DE'] });
    expect(locale).toBe('es');
    expect(t('start.start')).toBe('Jugar');
  });

  it('lets the dev ?lang override win over the saved choice', async () => {
    const { locale } = await load('?lang=de', { saved: 'es', languages: ['fr-FR'] });
    expect(locale).toBe('de');
  });

  it('saves and loads a validated choice', async () => {
    const store = new Map<string, string>();
    vi.resetModules();
    vi.stubGlobal('location', { search: '' });
    vi.stubGlobal('navigator', { languages: ['en-US'], language: 'en-US' });
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
    const { loadLangChoice, parseLangChoice, saveLangChoice } = await import('../src/i18n');
    expect(loadLangChoice()).toBe('auto');
    saveLangChoice('fr');
    expect(store.get('terrapin.lang')).toBe('fr');
    expect(loadLangChoice()).toBe('fr');
    expect(parseLangChoice('nope')).toBe('auto');
    expect(parseLangChoice('xx')).toBe('auto');
  });
});

describe('numbers, times and dates', () => {
  it('keeps the existing English clock format byte for byte', async () => {
    const { fmtTime } = await load();
    for (const ms of [0, 999, 1000, 59999, 60000, 61234, 3600000])
      expect(fmtTime(ms)).toBe(formatTime(ms));
  });

  it('formats numbers and dates with Intl', async () => {
    const { fmtDate, fmtNumber } = await load();
    expect(fmtNumber(1234)).toBe('1,234');
    const date = new Date('2020-01-02T00:00:00Z');
    expect(fmtDate(date)).toBe(new Intl.DateTimeFormat('en').format(date));
  });
});

describe('countryName()', () => {
  it("keeps today's English names, using the world.json fallback and EXTRA_LABEL", async () => {
    const { countryName } = await load();
    expect(countryName('FR', 'France')).toBe('France');
    expect(countryName('VA', 'Vatican City')).toBe('Vatican City');
    expect(countryName('XK', 'Kosovo')).toBe('Kosovo');
    expect(countryName('ZZ', 'Somewhere')).toBe('Somewhere');
  });

  it('knows the X-* places Intl cannot name', async () => {
    const { countryName } = await load();
    expect(countryName('X-USG', 'US Naval Base Guantanamo Bay')).toBe(
      'US Naval Base Guantanamo Bay',
    );
    expect(countryName('X-BJN', 'nope')).toBe('Bajo Nuevo Bank (Petrel Islands)');
  });

  it('uses translated names for the extras and X-* places', async () => {
    const { countryName } = await load('?lang=fr');
    expect(countryName('VA', 'Vatican City')).toBe('Cité du Vatican');
    expect(countryName('X-USG', 'fallback')).toBe('Base navale américaine de Guantánamo');
    expect(countryName('X-PGA', 'fallback')).toBe('Îles Spratly');
  });

  it('uses Intl.DisplayNames for other ISO codes, and falls back for unknown ones', async () => {
    const { countryName } = await load('?lang=fr');
    expect(countryName('DE', 'Germany')).toBe('Allemagne');
    expect(countryName('ZZ', 'Somewhere')).toBe('Somewhere');
  });
});

describe('pseudo-locale xx', () => {
  it('wraps every t() string so unextracted copy stands out', async () => {
    const { locale, plural, t } = await load('?lang=xx');
    expect(locale).toBe('xx');
    expect(t('start.start')).toBe('\u27e6Start\u27e7');
    expect(t('hud.miss', { name: 'France', penalty: 2 })).toBe(
      '\u27e6Miss: France (+2 s)\u27e7',
    );
    expect(plural('end.flags', 2)).toBe('\u27e62 flags\u27e7');
  });

  it('keeps numbers and country labels unwrapped', async () => {
    const { countryName, fmtTime } = await load('?lang=xx');
    expect(fmtTime(61234)).toBe('1:01.2');
    expect(countryName('FR', 'France')).toBe('France');
  });
});
