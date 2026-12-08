import type { Level } from '../types';
import type { Replay } from './replay';

// Personal bests in localStorage. Every failure mode (no storage, blocked storage,
// corrupt content) degrades to null/false: storage can never break a run.
const KEY = 'terrapin.best.';

const isReplay = (v: unknown): v is Replay =>
  typeof v === 'object' &&
  v !== null &&
  (v as Replay).v === 1 &&
  typeof (v as Replay).seed === 'string' &&
  ((v as Replay).level === 'easy' || (v as Replay).level === 'normal' || (v as Replay).level === 'hard') &&
  typeof (v as Replay).totalMs === 'number' &&
  Array.isArray((v as Replay).views) &&
  Array.isArray((v as Replay).commits);

export function loadBest(level: Level): Replay | null {
  try {
    const store = typeof localStorage === 'undefined' ? null : localStorage;
    const raw = store?.getItem(KEY + level);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isReplay(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Saves only when this replay is strictly faster than the stored best. */
export function saveBest(replay: Replay): boolean {
  try {
    const store = typeof localStorage === 'undefined' ? null : localStorage;
    if (!store) return false;
    const current = loadBest(replay.level);
    if (current && current.totalMs <= replay.totalMs) return false;
    store.setItem(KEY + replay.level, JSON.stringify(replay));
    return true;
  } catch {
    return false;
  }
}
