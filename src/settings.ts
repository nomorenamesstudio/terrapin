import type { CardLook } from './ui/share';
import {
  DEFAULT_EXTRAS,
  parseCrimeaChoice,
  parseExtras,
  type CrimeaChoice,
  type ExtraCode,
} from './worldview';

// User choices that outlive a run: UI/globe theme, globe style, the optional world
// view countries and the Crimea choice. Every read is failure-safe and every stored
// value is validated, so storage can never break the app.
export type ThemeChoice = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';
export type GlobeStyle = 'atlas' | 'lowpoly' | 'cork';
export type ReticleChoice = 'dot' | 'laser' | 'crosshair' | 'shadow';
export type ModeChoice = 'speedrun' | 'practice' | 'zen';
export type ZenLevel = 'easy' | 'normal' | 'hard';

export const DEFAULT_THEME: ThemeChoice = 'system';
export const DEFAULT_GLOBE_STYLE: GlobeStyle = 'atlas';
export const DEFAULT_MODE: ModeChoice = 'speedrun';
export const DEFAULT_ZEN_LEVEL: ZenLevel = 'easy';
export const THEME_CHOICES: readonly ThemeChoice[] = ['system', 'light', 'dark'];
export const GLOBE_STYLES: readonly GlobeStyle[] = ['atlas', 'lowpoly', 'cork'];
export const MODE_CHOICES: readonly ModeChoice[] = ['speedrun', 'practice', 'zen'];
export const ZEN_LEVELS: readonly ZenLevel[] = ['easy', 'normal', 'hard'];
export const RETICLES: readonly ReticleChoice[] = ['dot', 'laser', 'crosshair', 'shadow'];
export const RETICLE_KEY = 'terrapin.reticle';
export const THEME_KEY = 'terrapin.theme';
export const GLOBE_STYLE_KEY = 'terrapin.globeStyle';
export const EXTRAS_KEY = 'terrapin.extras';
export const CRIMEA_KEY = 'terrapin.crimea';
export const MODE_KEY = 'terrapin.mode';
export const HINTS_KEY = 'terrapin.hints';
export const ZEN_MUTED_KEY = 'terrapin.zen.muted';

export function parseThemeChoice(value: unknown): ThemeChoice {
  return THEME_CHOICES.includes(value as ThemeChoice) ? (value as ThemeChoice) : DEFAULT_THEME;
}

export function parseGlobeStyle(value: unknown): GlobeStyle {
  return GLOBE_STYLES.includes(value as GlobeStyle) ? (value as GlobeStyle) : DEFAULT_GLOBE_STYLE;
}

export function parseModeChoice(value: unknown): ModeChoice {
  return MODE_CHOICES.includes(value as ModeChoice) ? (value as ModeChoice) : DEFAULT_MODE;
}

export function parseZenLevel(value: unknown): ZenLevel {
  return ZEN_LEVELS.includes(value as ZenLevel) ? (value as ZenLevel) : DEFAULT_ZEN_LEVEL;
}

/** System follows the OS live; an explicit Light or Dark never does. */
export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): ResolvedTheme {
  if (choice === 'system') return prefersDark ? 'dark' : 'light';
  return choice;
}

function read(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  } catch {
    // a blocked store simply means the choice is not remembered
  }
}

export function loadThemeChoice(): ThemeChoice {
  return parseThemeChoice(read(THEME_KEY));
}

export function saveThemeChoice(choice: ThemeChoice): void {
  write(THEME_KEY, choice);
}

export function loadGlobeStyle(): GlobeStyle {
  return parseGlobeStyle(read(GLOBE_STYLE_KEY));
}

export function saveGlobeStyle(style: GlobeStyle): void {
  write(GLOBE_STYLE_KEY, style);
}

export function loadExtras(): ExtraCode[] {
  const raw = read(EXTRAS_KEY);
  return raw === null ? [...DEFAULT_EXTRAS] : parseExtras(raw);
}

export function saveExtras(extras: readonly ExtraCode[]): void {
  write(EXTRAS_KEY, extras.join(','));
}

export function loadCrimeaChoice(): CrimeaChoice {
  return parseCrimeaChoice(read(CRIMEA_KEY));
}

export function saveCrimeaChoice(choice: CrimeaChoice): void {
  write(CRIMEA_KEY, choice);
}

export function loadModeChoice(): ModeChoice {
  return parseModeChoice(read(MODE_KEY));
}

export function saveModeChoice(choice: ModeChoice): void {
  write(MODE_KEY, choice);
}

export function loadZenMuted(): boolean {
  return read(ZEN_MUTED_KEY) === '1';
}

export function saveZenMuted(muted: boolean): void {
  write(ZEN_MUTED_KEY, muted ? '1' : '0');
}

/** Practice hints: on unless the player turned them off. */
export function loadHints(): boolean {
  return read(HINTS_KEY) !== 'off';
}

export function saveHints(on: boolean): void {
  write(HINTS_KEY, on ? 'on' : 'off');
}

export function loadReticle(): ReticleChoice {
  const raw = read(RETICLE_KEY);
  return RETICLES.includes(raw as ReticleChoice) ? (raw as ReticleChoice) : 'dot';
}

export function saveReticle(choice: ReticleChoice): void {
  write(RETICLE_KEY, choice);
}

const CARD_LOOK_KEY = 'terrapin.cardLook';

/** The share card's remembered theme, with the style taken from the live globe. */
export function loadCardLook(style: GlobeStyle = DEFAULT_GLOBE_STYLE): CardLook {
  // Older values stored `theme-style`; only the theme segment is kept now.
  const theme = (read(CARD_LOOK_KEY) ?? '').split('-')[0];
  return {
    theme: theme === 'light' ? 'light' : 'dark',
    style,
  };
}

export function saveCardLook(look: CardLook): void {
  // The style follows the live globe, so only the theme is remembered.
  write(CARD_LOOK_KEY, look.theme);
}
