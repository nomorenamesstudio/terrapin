import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GLOBE_STYLE,
  DEFAULT_THEME,
  GLOBE_STYLE_KEY,
  GLOBE_STYLES,
  THEME_KEY,
  loadCardLook,
  loadGlobeStyle,
  loadThemeChoice,
  parseGlobeStyle,
  parseThemeChoice,
  resolveTheme,
  saveCardLook,
  saveGlobeStyle,
  saveThemeChoice,
} from '../src/settings';

afterEach(() => {
  vi.unstubAllGlobals();
});

const fakeStore = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
};

describe('settings values', () => {
  it('defaults to System and Atlas', () => {
    expect(DEFAULT_THEME).toBe('system');
    expect(DEFAULT_GLOBE_STYLE).toBe('atlas');
  });

  it('offers Atlas, Low-poly and Cork, in that order', () => {
    expect(GLOBE_STYLES).toEqual(['atlas', 'lowpoly', 'cork']);
  });

  it('accepts only the known values, and a bad or absent value falls back', () => {
    expect(parseThemeChoice('system')).toBe('system');
    expect(parseThemeChoice('light')).toBe('light');
    expect(parseThemeChoice('dark')).toBe('dark');
    for (const bad of ['', 'Light', 'sepia', null]) expect(parseThemeChoice(bad)).toBe('system');

    expect(parseGlobeStyle('atlas')).toBe('atlas');
    expect(parseGlobeStyle('lowpoly')).toBe('lowpoly');
    expect(parseGlobeStyle('cork')).toBe('cork');
    for (const bad of ['', 'Low-poly', 'Cork', 'globe', null]) expect(parseGlobeStyle(bad)).toBe('atlas');
  });

  it('resolves System from the live media preference and keeps an explicit choice', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('is failure-safe when storage is missing', () => {
    expect(loadThemeChoice()).toBe('system');
    expect(loadGlobeStyle()).toBe('atlas');
    expect(() => saveThemeChoice('light')).not.toThrow();
    expect(() => saveGlobeStyle('lowpoly')).not.toThrow();
  });

  it('reads what it saved and falls back on a stored bad value', () => {
    vi.stubGlobal('localStorage', fakeStore());
    saveThemeChoice('light');
    saveGlobeStyle('lowpoly');
    expect(loadThemeChoice()).toBe('light');
    expect(loadGlobeStyle()).toBe('lowpoly');
    saveGlobeStyle('cork');
    expect(loadGlobeStyle()).toBe('cork');

    vi.stubGlobal('localStorage', fakeStore({ [THEME_KEY]: 'sepia', [GLOBE_STYLE_KEY]: 'nope' }));
    expect(loadThemeChoice()).toBe('system');
    expect(loadGlobeStyle()).toBe('atlas');
  });

  it('remembers only the card theme and takes the style from the live globe', () => {
    const store = fakeStore();
    vi.stubGlobal('localStorage', store);
    expect(loadCardLook('cork')).toEqual({ theme: 'dark', style: 'cork' });
    saveCardLook({ theme: 'light', style: 'cork' });
    expect(store.data.get('terrapin.cardLook')).toBe('light');
    expect(loadCardLook('lowpoly')).toEqual({ theme: 'light', style: 'lowpoly' });

    // Older values stored `theme-style`; their theme still parses.
    vi.stubGlobal('localStorage', fakeStore({ 'terrapin.cardLook': 'light-lowpoly' }));
    expect(loadCardLook('atlas')).toEqual({ theme: 'light', style: 'atlas' });
    vi.stubGlobal('localStorage', fakeStore({ 'terrapin.cardLook': 'sepia-cork' }));
    expect(loadCardLook('cork')).toEqual({ theme: 'dark', style: 'cork' });
  });

  it('survives a storage that throws on every access', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(loadThemeChoice()).toBe('system');
    expect(loadGlobeStyle()).toBe('atlas');
    expect(() => saveThemeChoice('dark')).not.toThrow();
    expect(() => saveGlobeStyle('atlas')).not.toThrow();
  });
});
