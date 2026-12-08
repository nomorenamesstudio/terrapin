import type { Level } from '../types';
import type { Region } from '../regions';
import { isRegion } from '../regions';
import type { Replay } from './replay';

// Personal bests in localStorage. Every failure mode (no storage, blocked storage,
// corrupt content) degrades to null/false: storage can never break a run.
const KEY = 'terrapin.best.';
const REGION_KEY = 'terrapin.region';

/** Europe keeps the v1 key, so existing bests carry over untouched. */
export function bestKey(region: Region, level: Level): string {
  return region === 'europe' ? `${KEY}${level}` : `${KEY}${region}.${level}`;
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

export function loadBest(region: Region, level: Level): Replay | null {
  try {
    const store = typeof localStorage === 'undefined' ? null : localStorage;
    const raw = store?.getItem(bestKey(region, level));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isReplay(parsed)) return null;
    // v1 entries predate regions: they are Europe's.
    return { ...parsed, region: parsed.region ?? 'europe' };
  } catch {
    return null;
  }
}

/** Saves only when this replay is strictly faster than the stored best for its region. */
export function saveBest(replay: Replay): boolean {
  try {
    const store = typeof localStorage === 'undefined' ? null : localStorage;
    if (!store) return false;
    const current = loadBest(replay.region, replay.level);
    if (current && current.totalMs <= replay.totalMs) return false;
    store.setItem(bestKey(replay.region, replay.level), JSON.stringify(replay));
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
