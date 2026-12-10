// Zen progress is per region, level and extras set. It is deliberately separate from
// speedrun bests and statistics: Zen never writes those keys. Every read validates
// what it finds and every write is failure-safe, so junk or blocked storage can only
// mean "start fresh", never a broken run.
import { isRegion, type Region } from '../regions';
import type { ZenLevel } from '../settings';
import type { LonLat } from '../types';
import { extrasKey, parseExtras, type ExtraCode } from '../worldview';

export const ZEN_PROGRESS_KEY = 'terrapin.zen.progress';

export type ZenPlacement = { code: string; pin: LonLat };
export type ZenProgress = {
  v: 1;
  region: Region;
  level: ZenLevel;
  extras: ExtraCode[];
  order: string[];
  placed: ZenPlacement[];
};

export function zenProgressKey(
  region: Region,
  level: ZenLevel,
  extras: readonly ExtraCode[],
): string {
  return `${ZEN_PROGRESS_KEY}.${region}.${level}.${extrasKey(extras)}`;
}

const isLevel = (value: unknown): value is ZenLevel =>
  value === 'easy' || value === 'normal' || value === 'hard';

export const ZEN_PROGRESS_MIGRATED_KEY = 'terrapin.zen.progressMigrated';

/**
 * One-time rename for the three-level ladder: an old easy save is the new normal, an
 * old normal save is the new hard. A marker keeps a later Easy save from being moved.
 */
export function migrateZenProgress(): void {
  try {
    const store = typeof localStorage === 'undefined' ? null : localStorage;
    if (!store || store.getItem(ZEN_PROGRESS_MIGRATED_KEY) !== null) return;
    const keys: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (key !== null && key.startsWith(`${ZEN_PROGRESS_KEY}.`)) keys.push(key);
    }
    for (const from of ['normal', 'easy'] as const) {
      const next = from === 'normal' ? 'hard' : 'normal';
      for (const key of keys) {
        const parts = key.slice(ZEN_PROGRESS_KEY.length + 1).split('.');
        if (parts.length !== 3 || parts[1] !== from) continue;
        const [region, , extras] = parts;
        const target = `${ZEN_PROGRESS_KEY}.${region}.${next}.${extras}`;
        if (store.getItem(target) !== null) continue; // an existing new save wins
        const raw = store.getItem(key);
        if (raw === null) continue;
        let value: unknown;
        try {
          value = JSON.parse(raw);
        } catch {
          continue;
        }
        if (typeof value !== 'object' || value === null) continue;
        store.setItem(target, JSON.stringify({ ...value, level: next }));
        store.removeItem(key);
      }
    }
    store.setItem(ZEN_PROGRESS_MIGRATED_KEY, '1');
  } catch {
    // blocked storage: there was nothing saved to move, or the move can be retried
  }
}

const finitePin = (value: unknown): value is LonLat =>
  Array.isArray(value) &&
  value.length === 2 &&
  typeof value[0] === 'number' &&
  Number.isFinite(value[0]) &&
  typeof value[1] === 'number' &&
  Number.isFinite(value[1]) &&
  value[1] >= -90 &&
  value[1] <= 90;

/** The stored run for this key, or null when it is absent, junk or another run. */
export function parseZenProgress(
  raw: string | null,
  region: Region,
  level: ZenLevel,
  extras: readonly ExtraCode[],
): ZenProgress | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const data = value as Record<string, unknown>;
  if (data.v !== 1) return null;
  if (data.region !== region || data.level !== level || !isRegion(String(data.region))) return null;
  if (!Array.isArray(data.extras)) return null;
  const storedExtras = parseExtras(data.extras.join(','));
  if (storedExtras.join(',') !== parseExtras(extras.join(',')).join(',')) return null;
  if (!Array.isArray(data.order) || data.order.length === 0) return null;

  const order: string[] = [];
  for (const code of data.order) {
    if (typeof code !== 'string' || code.length === 0 || order.includes(code)) return null;
    order.push(code);
  }
  if (!Array.isArray(data.placed) || data.placed.length > order.length) return null;

  const placed: ZenPlacement[] = [];
  for (let i = 0; i < data.placed.length; i++) {
    const item = data.placed[i];
    if (typeof item !== 'object' || item === null) return null;
    const entry = item as Record<string, unknown>;
    if (entry.code !== order[i] || !finitePin(entry.pin)) return null;
    placed.push({ code: order[i], pin: [entry.pin[0], entry.pin[1]] });
  }
  if (!isLevel(data.level)) return null;
  return { v: 1, region, level, extras: storedExtras, order, placed };
}

export function loadZenProgress(
  region: Region,
  level: ZenLevel,
  extras: readonly ExtraCode[],
): ZenProgress | null {
  try {
    const store = typeof localStorage === 'undefined' ? null : localStorage;
    return parseZenProgress(store?.getItem(zenProgressKey(region, level, extras)) ?? null, region, level, extras);
  } catch {
    return null;
  }
}

export function saveZenProgress(progress: ZenProgress): void {
  try {
    const store = typeof localStorage === 'undefined' ? null : localStorage;
    store?.setItem(
      zenProgressKey(progress.region, progress.level, progress.extras),
      JSON.stringify(progress),
    );
  } catch {
    // a blocked or full store simply stops remembering; the run carries on
  }
}

export function clearZenProgress(
  region: Region,
  level: ZenLevel,
  extras: readonly ExtraCode[],
): void {
  try {
    const store = typeof localStorage === 'undefined' ? null : localStorage;
    store?.removeItem(zenProgressKey(region, level, extras));
  } catch {
    // blocked storage: there is nothing to clear
  }
}
