import { shuffle } from './rng';
import type { Rules } from '../types';

export type RunState = {
  order: string[]; // shuffled country codes, the flag order for this seed
  index: number; // flags answered correctly so far; order[index] is the current flag
  startedAt: number; // performance.now() when the first flag appeared
  penaltyMs: number; // accumulated wrong-commit penalties
  misses: number;
  splits: number[]; // elapsed at every 10th correct flag and at the last
  finishedMs: number | null;
};

/** Codes are sorted before shuffling so the caller's input order never matters. */
export function startRun(codes: string[], seed: string, now: number): RunState {
  return {
    order: shuffle([...codes].sort(), seed),
    index: 0,
    startedAt: now,
    penaltyMs: 0,
    misses: 0,
    splits: [],
    finishedMs: null,
  };
}

export function commit(
  state: RunState,
  hit: string | null,
  rules: Rules,
  now: number,
): { state: RunState; correct: boolean } {
  if (state.finishedMs !== null) return { state, correct: false }; // a finished run is frozen
  if (hit !== state.order[state.index]) {
    return {
      state: { ...state, penaltyMs: state.penaltyMs + rules.penaltyMs, misses: state.misses + 1 },
      correct: false,
    };
  }
  const index = state.index + 1;
  const finished = index >= state.order.length;
  const elapsed = now - state.startedAt + state.penaltyMs;
  const splits =
    finished || index % 10 === 0 ? [...state.splits, elapsed] : state.splits;
  return {
    state: { ...state, index, splits, finishedMs: finished ? elapsed : null },
    correct: true,
  };
}

export function elapsedMs(state: RunState, now: number): number {
  if (state.finishedMs !== null) return state.finishedMs;
  return now - state.startedAt + state.penaltyMs;
}

/** The flag count a split reports: every 10th correct flag, and the region's last. */
export function splitFlagCount(splitIndex: number, total: number): number {
  return Math.min((splitIndex + 1) * 10, total);
}

/** m:ss.t — tenths truncated, so the timer never shows a time it hasn't reached. */
export function formatTime(ms: number): string {
  const t = Math.max(0, ms);
  const m = Math.floor(t / 60000);
  const s = Math.floor((t % 60000) / 1000);
  const tenth = Math.floor((t % 1000) / 100);
  return `${m}:${String(s).padStart(2, '0')}.${tenth}`;
}
