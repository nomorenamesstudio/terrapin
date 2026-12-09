// Local run history and totals. History is capped so storage can never fill; every
// read validates what it finds and every write is failure-safe. Existing best times
// live under their own keys and are shown separately, so they survive this history.
import type { Level } from '../types';
import { REGION_ORDER, isRegion } from '../regions';
import type { Region } from '../regions';
import { ALL_EXTRAS, EXTRAS_SETS, extrasKey, isAllExtras, type ExtraCode } from '../worldview';
import { formatTime } from './run';
import { bestKey } from './storage';

export const STATS_KEY = 'terrapin.stats';
export const MAX_HISTORY = 500;
export const LEVELS: readonly Level[] = ['easy', 'medium', 'hard'];

/** History is per extras set; the all-four set keeps the old key. */
export function statsKey(extras: readonly ExtraCode[] = ALL_EXTRAS): string {
  return isAllExtras(extras) ? STATS_KEY : `${STATS_KEY}.${extrasKey(extras)}`;
}

export type RunRecord = {
  region: Region;
  level: Level;
  totalMs: number;
  misses: number;
};

export type StatsData = {
  v: 1;
  started: number;
  finished: number;
  misses: number;
  runs: RunRecord[];
};

export type Trend = {
  kind: 'none' | 'one' | 'faster' | 'slower' | 'same';
  text: string;
};

export function emptyStats(): StatsData {
  return { v: 1, started: 0, finished: 0, misses: 0, runs: [] };
}

const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;

const isLevel = (value: unknown): value is Level =>
  value === 'easy' || value === 'medium' || value === 'hard';

/** Never trusts stored data: bad shapes, unknown regions and broken runs are dropped. */
export function parseStats(raw: string | null): StatsData {
  if (!raw) return emptyStats();
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return emptyStats();
  }
  if (typeof value !== 'object' || value === null) return emptyStats();
  const data = value as Record<string, unknown>;
  if (data.v !== 1) return emptyStats();

  const runs: RunRecord[] = [];
  if (Array.isArray(data.runs)) {
    for (const item of data.runs) {
      if (typeof item !== 'object' || item === null) continue;
      const run = item as Record<string, unknown>;
      if (typeof run.region !== 'string' || !isRegion(run.region)) continue;
      if (!isLevel(run.level)) continue;
      if (typeof run.totalMs !== 'number' || !Number.isFinite(run.totalMs) || run.totalMs < 0)
        continue;
      runs.push({
        region: run.region,
        level: run.level,
        totalMs: run.totalMs,
        misses: count(run.misses),
      });
    }
  }

  const finished = count(data.finished);
  return {
    v: 1,
    started: Math.max(count(data.started), finished),
    finished,
    misses: count(data.misses),
    runs: runs.slice(-MAX_HISTORY),
  };
}

function read(extras: readonly ExtraCode[]): string | null {
  try {
    return typeof localStorage === 'undefined'
      ? null
      : localStorage.getItem(statsKey(extras));
  } catch {
    return null;
  }
}

export function loadStats(extras: readonly ExtraCode[] = ALL_EXTRAS): StatsData {
  return parseStats(read(extras));
}

function write(data: StatsData, extras: readonly ExtraCode[]): void {
  try {
    if (typeof localStorage !== 'undefined')
      localStorage.setItem(statsKey(extras), JSON.stringify(data));
  } catch {
    // a blocked or full store simply stops recording; the game carries on
  }
}

/** Called when the first flag appears. An abandoned run stays in the started count. */
export function recordRunStarted(extras: readonly ExtraCode[] = ALL_EXTRAS): void {
  const data = loadStats(extras);
  data.started += 1;
  write(data, extras);
}

/** Called once a run reaches its last flag. Abandoned runs never call this. */
export function recordRunFinished(
  region: Region,
  level: Level,
  totalMs: number,
  misses: number,
  extras: readonly ExtraCode[] = ALL_EXTRAS,
): void {
  const data = loadStats(extras);
  data.finished += 1;
  data.misses += count(misses);
  data.runs.push({ region, level, totalMs: count(totalMs), misses: count(misses) });
  if (data.runs.length > MAX_HISTORY) data.runs.splice(0, data.runs.length - MAX_HISTORY);
  write(data, extras);
}

/** Clears history, totals and every best time on this device, in every extras set. */
export function resetStats(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    for (const extras of EXTRAS_SETS) {
      for (const region of REGION_ORDER)
        for (const level of LEVELS) localStorage.removeItem(bestKey(region, level, extras));
      localStorage.removeItem(statsKey(extras));
    }
  } catch {
    // blocked storage: there is nothing to clear
  }
}

export function timesFor(data: StatsData, region: Region, level: Level): number[] {
  return data.runs
    .filter((run) => run.region === region && run.level === level)
    .map((run) => run.totalMs);
}

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/** A plain-language verdict from the run times, in the order they were finished. */
export function trendOf(times: readonly number[]): Trend {
  if (times.length === 0)
    return { kind: 'none', text: 'No finished runs yet for this region and level.' };
  if (times.length === 1)
    return {
      kind: 'one',
      text: 'One finished run so far. Play more to see whether you are getting faster or slower.',
    };
  if (times.length === 2) {
    const diff = times[1] - times[0];
    if (diff === 0) return { kind: 'same', text: 'Your latest run matched the one before.' };
    return diff < 0
      ? {
          kind: 'faster',
          text: `Your latest run was ${formatTime(Math.abs(diff))} faster than the one before.`,
        }
      : {
          kind: 'slower',
          text: `Your latest run was ${formatTime(diff)} slower than the one before.`,
        };
  }

  const half = Math.floor(times.length / 2);
  const first = mean(times.slice(0, half));
  const latest = mean(times.slice(half));
  const diff = latest - first;
  if (Math.abs(diff) < Math.max(250, first * 0.005))
    return {
      kind: 'same',
      text: 'Your times are holding steady: the latest half averages about the same as the first.',
    };
  return diff < 0
    ? {
        kind: 'faster',
        text: `You are getting faster: the latest half averages ${formatTime(
          Math.abs(diff),
        )} less than the first half.`,
      }
    : {
        kind: 'slower',
        text: `You are getting slower: the latest half averages ${formatTime(
          diff,
        )} more than the first half.`,
      };
}

/**
 * Points for a simple chart: earlier runs left to right, slower times at the top.
 * SVG y grows downward, so an improving (falling) time draws a falling line.
 */
export function graphPoints(
  times: readonly number[],
  width: number,
  height: number,
  pad: number,
): { x: number; y: number }[] {
  if (times.length === 0) return [];
  const min = times.reduce((a, b) => Math.min(a, b), Infinity);
  const max = times.reduce((a, b) => Math.max(a, b), -Infinity);
  const span = max - min;
  return times.map((time, i) => ({
    x: times.length === 1 ? width / 2 : pad + (i / (times.length - 1)) * (width - pad * 2),
    y: span === 0 ? height / 2 : pad + ((max - time) / span) * (height - pad * 2),
  }));
}
