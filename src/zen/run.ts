// Zen run state: the same seeded order as Speedrun, but a wrong placement changes
// nothing. There is no clock, penalty or miss count to get wrong.
import { shuffle } from '../game/rng';
import type { LonLat } from '../types';
import type { ZenPlacement } from './progress';

export type ZenRun = { order: string[]; placed: ZenPlacement[] };

/** Codes are sorted before shuffling, so the caller's input order never matters. */
export function startZenRun(codes: string[], seed: string): ZenRun {
  return { order: shuffle([...codes].sort(), seed), placed: [] };
}

export function nextFlag(run: ZenRun): string | null {
  return run.order[run.placed.length] ?? null;
}

export function zenFinished(run: ZenRun): boolean {
  return run.placed.length >= run.order.length;
}

/** The next run state on a correct placement; null for a miss or a finished run. */
export function placeFlag(run: ZenRun, hit: string | null, pin: LonLat): ZenRun | null {
  if (hit === null || zenFinished(run) || hit !== nextFlag(run)) return null;
  return { ...run, placed: [...run.placed, { code: hit, pin }] };
}
