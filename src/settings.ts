// User choices that outlive a run: UI/globe theme and globe style. Every read is
// failure-safe and every stored value is validated, so storage can never break the app.
export type ThemeChoice = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';
export type GlobeStyle = 'atlas' | 'lowpoly';

export const DEFAULT_THEME: ThemeChoice = 'system';
export const DEFAULT_GLOBE_STYLE: GlobeStyle = 'atlas';
export const THEME_CHOICES: readonly ThemeChoice[] = ['system', 'light', 'dark'];
export const GLOBE_STYLES: readonly GlobeStyle[] = ['atlas', 'lowpoly'];
export const THEME_KEY = 'terrapin.theme';
export const GLOBE_STYLE_KEY = 'terrapin.globeStyle';

export function parseThemeChoice(value: unknown): ThemeChoice {
  return THEME_CHOICES.includes(value as ThemeChoice) ? (value as ThemeChoice) : DEFAULT_THEME;
}

export function parseGlobeStyle(value: unknown): GlobeStyle {
  return GLOBE_STYLES.includes(value as GlobeStyle) ? (value as GlobeStyle) : DEFAULT_GLOBE_STYLE;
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
