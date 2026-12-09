import type { Level } from '../types';
import type { Region } from '../regions';
import { isRegion } from '../regions';
import { ALL_EXTRAS, extrasKey, isAllExtras, type ExtraCode } from '../worldview';
import type { Replay } from './replay';

// Personal bests in localStorage. Every failure mode (no storage, blocked storage,
// corrupt content) degrades to null/false: storage can never break a run.
const KEY = 'terrapin.best.';
const REGION_KEY = 'terrapin.region';

/**
 * Bests are per region, level and set of extras. The all-four set keeps the old keys,
 * because every best stored before the world view options existed was set with all
 * four extras on; the default (none) and every other set get a suffix.
 */
export function bestKey(
  region: Region,
  level: Level,
  extras: readonly ExtraCode[] = ALL_EXTRAS,
): string {
  if (isAllExtras(extras))
    return region === 'europe' ? `${KEY}${level}` : `${KEY}${region}.${level}`;
  return `${KEY}${region}.${level}.${extrasKey(extras)}`;
}

const isReplay = (v: unknown): v is Replay => {
  const r = v as Replay;
  return (
    typeof v === 'object' &&
    v !== null &&
    r.v === 1 &&
    typeof r.seed === 'string' &&
    (r.level === 'easy' || r.level === 'medium' || r.level === 'hard') &&
    (r.region === undefined || isRegion(r.region)) &&
    typeof r.totalMs === 'number' &&
    Array.isArray(r.views) &&
    Array.isArray(r.commits)
  );
};

export function loadBest(
  region: Region,
  level: Level,
  extras: readonly ExtraCode[] = ALL_EXTRAS,
): Replay | null {
  try {
    const store = typeof localStorage === 'undefined' ? null : localStorage;
    const raw = store?.getItem(bestKey(region, level, extras));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isReplay(parsed)) return null;
    // v1 entries predate regions: they are Europe's.
    return { ...parsed, region: parsed.region ?? 'europe' };
  } catch {
    return null;
  }
}

/** Saves only when this replay is strictly faster than the stored best for its set. */
export function saveBest(
  replay: Replay,
  extras: readonly ExtraCode[] = ALL_EXTRAS,
): boolean {
  try {
    const store = typeof localStorage === 'undefined' ? null : localStorage;
    if (!store) return false;
    const current = loadBest(replay.region, replay.level, extras);
    if (current && current.totalMs <= replay.totalMs) return false;
    store.setItem(bestKey(replay.region, replay.level, extras), JSON.stringify(replay));
    return true;
  } catch {
    return false;
  }
}

/** The remembered start-screen region, or null. Failure never breaks the menu. */
export function loadRegion(): Region | null {
  try {
    const store = typeof localStorage === 'undefined' ? null : localStorage;
    const value = store?.getItem(REGION_KEY);
    return value && isRegion(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveRegion(region: Region): void {
  try {
    const store = typeof localStorage === 'undefined' ? null : localStorage;
    store?.setItem(REGION_KEY, region);
  } catch {
    // a blocked store simply means the choice is not remembered
  }
}
