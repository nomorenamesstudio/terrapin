import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  hostOf,
  mergedWith,
  ALL_EXTRAS,
  DEFAULT_CRIMEA,
  DEFAULT_EXTRAS,
  EXTRA_CODES,
  EXTRAS_SETS,
  activeCodes,
  extrasKey,
  extrasParam,
  isAllExtras,
  parseCrimeaChoice,
  parseExtras,
  parseExtrasParam,
} from '../src/worldview';
import { loadBest, saveBest } from '../src/game/storage';
import {
  loadExtras,
  saveExtras,
  loadCrimeaChoice,
  saveCrimeaChoice,
  EXTRAS_KEY,
  CRIMEA_KEY,
} from '../src/settings';
import type { Replay } from '../src/game/replay';

afterEach(() => {
  vi.unstubAllGlobals();
});

const fakeStore = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
};

const replay = (totalMs: number, region: 'europe' | 'africa' = 'europe'): Replay => ({
  v: 1,
  seed: 's',
  level: 'easy',
  region,
  totalMs,
  views: [[0, 15, 52, 1.5]],
  commits: [],
});

describe('world view values', () => {
  it('has four extras, all on by default, and Crimea in Ukraine by default', () => {
    expect([...EXTRA_CODES].sort()).toEqual(['PS', 'TW', 'VA', 'XK']);
    expect(DEFAULT_EXTRAS).toEqual([...EXTRA_CODES]);
    expect(DEFAULT_CRIMEA).toBe('ukraine');
    expect(ALL_EXTRAS).toHaveLength(4);
    expect(EXTRAS_SETS).toHaveLength(16);
  });

  it('counts only selected extras from the region list', () => {
    expect(activeCodes('europe', [])).toHaveLength(44);
    expect(activeCodes('europe', ALL_EXTRAS)).toHaveLength(46);
    expect(activeCodes('asia', [])).toHaveLength(61);
    expect(activeCodes('asia', ALL_EXTRAS)).toHaveLength(63);
    expect(activeCodes('world', [])).toHaveLength(193);
    expect(activeCodes('world', ALL_EXTRAS)).toHaveLength(197);
    expect(activeCodes('africa', [])).toHaveLength(54);
    expect(activeCodes('europe', ['VA', 'XK'])).toContain('VA');
    expect(activeCodes('europe', ['VA', 'XK'])).toContain('XK');
    expect(activeCodes('europe', [])).not.toContain('VA');
    expect(activeCodes('europe', [])).not.toContain('XK');
    expect(activeCodes('asia', [])).not.toContain('PS');
    expect(activeCodes('asia', [])).not.toContain('TW');
  });

  it('merges a switched-off extra into its host for judging and painting', () => {
    expect(hostOf('XK', [])).toBe('RS');
    expect(hostOf('XK', ['XK'])).toBe('XK');
    expect(hostOf('TW', ['VA'])).toBe('CN');
    expect(hostOf('FR', [])).toBe('FR');
    expect(mergedWith('RS', [])).toEqual(['RS', 'XK']);
    expect(mergedWith('RS', ['XK'])).toEqual(['RS']);
    expect(mergedWith('IL', ['VA', 'XK', 'TW'])).toEqual(['IL', 'PS']);
  });

  it('keeps only known extras from a stored value, in canonical order', () => {
    expect(parseExtras('tw,VA')).toEqual(['VA', 'TW']);
    expect(parseExtras('VA,PS,XK,TW')).toEqual([...EXTRA_CODES]);
    expect(parseExtras('')).toEqual([]);
    expect(parseExtras('mars,<img src=x>,TW')).toEqual(['TW']);
    expect(parseExtras('tw,tw')).toEqual(['TW']);
  });

  it('tells an absent link parameter from an empty one and ignores bad codes', () => {
    expect(parseExtrasParam(null)).toBeNull();
    expect(parseExtrasParam(undefined)).toBeNull();
    expect(parseExtrasParam('')).toEqual([]);
    expect(parseExtrasParam('va,ps')).toEqual(['VA', 'PS']);
    expect(parseExtrasParam('va,<img>')).toEqual(['VA']);
    expect(parseExtrasParam('<script>alert(1)</script>')).toEqual([]);
  });

  it('writes canonical share and storage forms', () => {
    expect(extrasParam(['TW', 'VA'])).toBe('va,tw');
    expect(extrasParam([])).toBe('');
    expect(extrasKey(['TW', 'VA'])).toBe('va-tw');
    expect(extrasKey([])).toBe('none');
    expect(isAllExtras([...EXTRA_CODES])).toBe(true);
    expect(isAllExtras(['VA', 'PS', 'XK'])).toBe(false);
    expect(isAllExtras([])).toBe(false);
  });

  it('accepts only Ukraine or Russia for Crimea, falling back to Ukraine', () => {
    expect(parseCrimeaChoice('ukraine')).toBe('ukraine');
    expect(parseCrimeaChoice('russia')).toBe('russia');
    for (const bad of ['', 'Russia', 'soviet', null, 7]) expect(parseCrimeaChoice(bad)).toBe('ukraine');
  });
});

describe('world view settings', () => {
  it('defaults safely when storage is absent, broken or full of bad values', () => {
    expect(loadExtras()).toEqual([...EXTRA_CODES]);
    expect(loadCrimeaChoice()).toBe('ukraine');
    expect(() => saveExtras(['VA'])).not.toThrow();
    expect(() => saveCrimeaChoice('russia')).not.toThrow();

    vi.stubGlobal('localStorage', fakeStore({ [EXTRAS_KEY]: 'nope,<img>', [CRIMEA_KEY]: 'mars' }));
    expect(loadExtras()).toEqual([]);
    expect(loadCrimeaChoice()).toBe('ukraine');

    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(loadExtras()).toEqual([...EXTRA_CODES]);
    expect(loadCrimeaChoice()).toBe('ukraine');
    expect(() => saveExtras(['XK'])).not.toThrow();
    expect(() => saveCrimeaChoice('russia')).not.toThrow();
  });

  it('reads back what it saved', () => {
    vi.stubGlobal('localStorage', fakeStore());
    saveExtras(['TW', 'VA']);
    saveCrimeaChoice('russia');
    expect(loadExtras()).toEqual(['VA', 'TW']);
    expect(loadCrimeaChoice()).toBe('russia');
  });
});

describe('best times per extras set', () => {
  it('keeps the old keys for all four extras and gives every other set its own key', () => {
    const store = fakeStore();
    vi.stubGlobal('localStorage', store);

    expect(saveBest(replay(60_000), ALL_EXTRAS)).toBe(true);
    expect(store.data.has('terrapin.best.easy')).toBe(true); // legacy all-on key
    expect(loadBest('europe', 'easy', ALL_EXTRAS)?.totalMs).toBe(60_000);

    expect(saveBest(replay(70_000, 'africa'), ALL_EXTRAS)).toBe(true);
    expect(store.data.has('terrapin.best.africa.easy')).toBe(true);

    expect(saveBest(replay(40_000), [])).toBe(true);
    expect(store.data.has('terrapin.best.europe.easy.none')).toBe(true);
    expect(loadBest('europe', 'easy', [])?.totalMs).toBe(40_000);
    expect(loadBest('europe', 'easy', ALL_EXTRAS)?.totalMs).toBe(60_000); // untouched

    expect(saveBest(replay(30_000), ['VA'])).toBe(true);
    expect(loadBest('europe', 'easy', ['VA'])?.totalMs).toBe(30_000);
    expect(loadBest('europe', 'easy', ['VA', 'XK'])).toBeNull();
  });

  it('keeps an existing legacy best when the default set starts empty', () => {
    const store = fakeStore({
      'terrapin.best.easy': JSON.stringify({ ...replay(55_000), region: undefined }),
    });
    vi.stubGlobal('localStorage', store);
    expect(loadBest('europe', 'easy', [])).toBeNull();
    expect(loadBest('europe', 'easy', ALL_EXTRAS)?.totalMs).toBe(55_000);
  });
});
