// The world view: four optional extra countries and the Crimea choice. The UN members
// are always playable; the extras are on by default, and one switched off joins its host. This module is pure so the same
// rules feed settings, the region lists, drawing, judging, storage and share links.
import { REGION_CODES } from './regions';
import type { Region } from './regions';

export const EXTRA_CODES = ['VA', 'PS', 'XK', 'TW'] as const;
export type ExtraCode = (typeof EXTRA_CODES)[number];

export const EXTRA_LABEL: Record<ExtraCode, string> = {
  VA: 'Vatican City',
  PS: 'Palestine',
  XK: 'Kosovo',
  TW: 'Taiwan',
};

export type CrimeaChoice = 'ukraine' | 'russia';
export const DEFAULT_CRIMEA: CrimeaChoice = 'ukraine';

export const DEFAULT_EXTRAS: readonly ExtraCode[] = [...EXTRA_CODES];
export const ALL_EXTRAS: readonly ExtraCode[] = [...EXTRA_CODES];

const EXTRA_SET: ReadonlySet<string> = new Set(EXTRA_CODES);

/** All sixteen subsets, used to clear every stored best and stats set on reset. */
export const EXTRAS_SETS: readonly (readonly ExtraCode[])[] = Array.from(
  { length: 1 << EXTRA_CODES.length },
  (_, mask) => EXTRA_CODES.filter((_, i) => mask & (1 << i)),
);

/** Known extras only, de-duplicated and in the fixed list order. */
export function parseExtras(value: unknown): ExtraCode[] {
  if (typeof value !== 'string') return [];
  const seen = new Set(value.toUpperCase().split(/[^A-Z]+/));
  return EXTRA_CODES.filter((code) => seen.has(code));
}

/**
 * A `extras` query value: absent (null) means "use the saved setting", an empty or
 * invalid value means none. Only known codes survive, so nothing is ever rendered raw.
 */
export function parseExtrasParam(value: string | null | undefined): ExtraCode[] | null {
  if (value === null || value === undefined) return null;
  return parseExtras(value);
}

/** The query value a share link carries. */
export function extrasParam(extras: readonly string[]): string {
  return parseExtras(extras.join(',')).map((code) => code.toLowerCase()).join(',');
}

/** The storage-key form; the all-four set uses the legacy keys by convention. */
export function extrasKey(extras: readonly string[]): string {
  return parseExtras(extras.join(',')).map((code) => code.toLowerCase()).join('-') || 'none';
}

export function isAllExtras(extras: readonly string[]): boolean {
  return parseExtras(extras.join(',')).length === EXTRA_CODES.length;
}

export function parseCrimeaChoice(value: unknown): CrimeaChoice {
  return value === 'russia' ? 'russia' : DEFAULT_CRIMEA;
}

/** The region list with unchecked extras removed. Order follows the region list. */
export function activeCodes(region: Region, extras: readonly string[]): string[] {
  const on = new Set(parseExtras(extras.join(',')));
  return REGION_CODES[region].filter((code) => !EXTRA_SET.has(code) || on.has(code as ExtraCode));
}

/** Where a switched-off extra goes: it is drawn, judged and painted as this country. */
export const EXTRA_HOST: Record<ExtraCode, string> = { VA: 'IT', PS: 'IL', XK: 'RS', TW: 'CN' };

/** The code a hit counts as: an extra that is off counts as its host. */
export function hostOf(code: string, extras: readonly string[]): string {
  return EXTRA_SET.has(code) && !extras.includes(code) ? EXTRA_HOST[code as ExtraCode] : code;
}

/** A country with the switched-off extras that joined it, so they paint together. */
export function mergedWith(code: string, extras: readonly string[]): string[] {
  return [code, ...EXTRA_CODES.filter((x) => EXTRA_HOST[x] === code && !extras.includes(x))];
}
