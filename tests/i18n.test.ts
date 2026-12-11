import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatTime } from '../src/game/run';
import { en } from '../src/i18n/en';

type I18n = typeof import('../src/i18n');

/** Load the module fresh with a forced ?lang= search (the dev/test-only path). */
async function load(search = ''): Promise<I18n> {
  vi.resetModules();
  vi.stubGlobal('location', { search });
  return import('../src/i18n');
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('English dictionary', () => {
  it('has a non-empty value for every key, and plurals carry one and other', () => {
    const entries = Object.entries(en);
    expect(entries.length).toBeGreaterThan(100);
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
      'stats.title',
      'zen.endTitle',
    ] as const)
      expect(en[key]).toBeTypeOf('string');
  });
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

  it('falls back to English when the active dictionary has no entry', async () => {
    const { t } = await load('?lang=fr');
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

  it('uses Intl.PluralRules and dictionary forms for another locale', async () => {
    const { plural } = await load('?lang=fr');
    // French still gets the English fallback forms, selected by the French rule.
    expect(plural('end.flags', 1)).toBe('1 flag');
    expect(plural('end.flags', 2)).toBe('2 flags');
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
  it('keeps today\'s English names, using the world.json fallback and EXTRA_LABEL', async () => {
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

  it('uses Intl.DisplayNames for ISO codes in other locales, and falls back for X-*', async () => {
    const { countryName } = await load('?lang=fr');
    expect(countryName('DE', 'Germany')).toBe('Allemagne');
    expect(countryName('X-USG', 'fallback')).toBe('US Naval Base Guantanamo Bay');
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
