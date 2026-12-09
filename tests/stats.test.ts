import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_HISTORY,
  STATS_KEY,
  emptyStats,
  graphPoints,
  loadStats,
  parseStats,
  recordRunFinished,
  recordRunStarted,
  resetStats,
  statsKey,
  timesFor,
  trendOf,
} from '../src/game/stats';
import { ALL_EXTRAS } from '../src/worldview';
import type { StatsData } from '../src/game/stats';
import { bestKey } from '../src/game/storage';

afterEach(() => {
  vi.unstubAllGlobals();
});

const fakeStore = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
};

const run = (totalMs: number, region: 'europe' | 'africa' = 'europe', level: 'easy' | 'hard' = 'easy') => ({
  region,
  level,
  totalMs,
  misses: 0,
});

describe('statistics storage', () => {
  it('starts empty when storage has nothing or is unavailable', () => {
    expect(loadStats()).toEqual(emptyStats());
    const store = fakeStore();
    vi.stubGlobal('localStorage', store);
    expect(loadStats()).toEqual(emptyStats());
  });

  it('treats junk and partial data as empty without throwing', () => {
    for (const raw of ['not json', 'null', '[]', '{"v":1,"runs":"nope"}', '{"started":-2}']) {
      expect(parseStats(raw)).toEqual(emptyStats());
    }
    expect(parseStats('{"v":2,"started":3,"runs":[{"region":"mars","level":"easy","totalMs":5}]}')).toEqual(emptyStats());
  });

  it('keeps valid runs, drops junk entries and caps the history', () => {
    const runs = Array.from({ length: MAX_HISTORY + 20 }, (_, i) => run(i * 1000));
    runs.push({ ...run(1), level: 'nope' as 'easy' });
    const data = parseStats(JSON.stringify({ v: 1, started: 600, finished: 540, misses: 12, runs }));
    expect(data.started).toBe(600);
    expect(data.finished).toBe(540);
    expect(data.misses).toBe(12);
    expect(data.runs).toHaveLength(MAX_HISTORY);
    expect(data.runs[0].totalMs).toBe(20_000); // the oldest 20 were dropped
    expect(data.runs.at(-1)!.totalMs).toBe((MAX_HISTORY + 19) * 1000);
  });
});

describe('recording runs', () => {
  it('counts a started run, and an abandoned run as started only', () => {
    const store = fakeStore();
    vi.stubGlobal('localStorage', store);
    recordRunStarted();
    recordRunStarted();
    recordRunFinished('europe', 'easy', 61_000, 2);
    const stats = loadStats();
    expect(stats.started).toBe(2);
    expect(stats.finished).toBe(1);
    expect(stats.misses).toBe(2);
    expect(stats.runs).toEqual([{ ...run(61_000), misses: 2 }]);
  });

  it('keeps the totals beyond the history cap and drops only the oldest entries', () => {
    vi.stubGlobal('localStorage', fakeStore());
    for (let i = 0; i < MAX_HISTORY + 5; i++) {
      recordRunStarted();
      recordRunFinished('europe', 'easy', i * 1000, 1);
    }
    const stats = loadStats();
    expect(stats.started).toBe(MAX_HISTORY + 5);
    expect(stats.finished).toBe(MAX_HISTORY + 5);
    expect(stats.misses).toBe(MAX_HISTORY + 5);
    expect(stats.runs).toHaveLength(MAX_HISTORY);
    expect(stats.runs[0].totalMs).toBe(5000);
  });

  it('never throws when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    });
    expect(loadStats()).toEqual(emptyStats());
    expect(() => recordRunStarted()).not.toThrow();
    expect(() => recordRunFinished('europe', 'hard', 1, 0)).not.toThrow();
    expect(() => resetStats()).not.toThrow();
  });
});

describe('per-extras storage', () => {
  it('keeps history and totals separate per set of extras, with the old key as all four', () => {
    const store = fakeStore();
    vi.stubGlobal('localStorage', store);
    recordRunStarted(ALL_EXTRAS);
    recordRunFinished('europe', 'easy', 61_000, 2, ALL_EXTRAS);
    recordRunStarted([]);
    recordRunFinished('europe', 'easy', 45_000, 1, []);

    expect(loadStats(ALL_EXTRAS).started).toBe(1);
    expect(loadStats(ALL_EXTRAS).runs).toEqual([{ ...run(61_000), misses: 2 }]);
    expect(store.data.has(STATS_KEY)).toBe(true); // legacy key, all four extras

    expect(loadStats([]).started).toBe(1);
    expect(loadStats([]).runs).toEqual([{ ...run(45_000), misses: 1 }]);
    expect(store.data.has(statsKey([]))).toBe(true);
    expect(loadStats(['VA'])).toEqual(emptyStats());
  });
});

describe('reset', () => {
  it('clears history, totals and every stored best time in every extras set', () => {
    const store = fakeStore({
      [STATS_KEY]: JSON.stringify({ v: 1, started: 4, finished: 3, misses: 2, runs: [run(10)] }),
      [statsKey([])]: JSON.stringify({ v: 1, started: 1, finished: 1, misses: 0, runs: [run(9)] }),
      [statsKey(['TW'])]: JSON.stringify({ v: 1, started: 1, finished: 1, misses: 0, runs: [run(8)] }),
      [bestKey('europe', 'easy')]: 'best',
      [bestKey('europe', 'hard')]: 'best',
      [bestKey('africa', 'medium')]: 'best',
      [bestKey('europe', 'easy', [])]: 'best',
      [bestKey('world', 'hard', ['VA', 'XK'])]: 'best',
    });
    vi.stubGlobal('localStorage', store);
    resetStats();
    expect(loadStats()).toEqual(emptyStats());
    expect(loadStats([])).toEqual(emptyStats());
    expect(loadStats(['TW'])).toEqual(emptyStats());
    expect(store.data.has(bestKey('europe', 'easy'))).toBe(false);
    expect(store.data.has(bestKey('europe', 'hard'))).toBe(false);
    expect(store.data.has(bestKey('africa', 'medium'))).toBe(false);
    expect(store.data.has(bestKey('europe', 'easy', []))).toBe(false);
    expect(store.data.has(bestKey('world', 'hard', ['VA', 'XK']))).toBe(false);
    expect(store.data.has(STATS_KEY)).toBe(false);
  });
});

describe('trend wording', () => {
  it('is sensible with 0 and 1 runs', () => {
    expect(trendOf([]).kind).toBe('none');
    expect(trendOf([60_000]).kind).toBe('one');
    expect(trendOf([60_000]).text.toLowerCase()).toContain('one finished run');
  });

  it('compares two runs directly', () => {
    expect(trendOf([60_000, 55_000])).toMatchObject({ kind: 'faster' });
    expect(trendOf([60_000, 55_000]).text).toContain('faster');
    expect(trendOf([55_000, 60_000])).toMatchObject({ kind: 'slower' });
    expect(trendOf([55_000, 60_000]).text).toContain('slower');
    expect(trendOf([60_000, 60_000]).kind).toBe('same');
  });

  it('compares the first and latest half for many runs', () => {
    expect(trendOf([100_000, 100_000, 100_000, 80_000, 80_000, 80_000]).kind).toBe('faster');
    expect(trendOf([80_000, 80_000, 80_000, 100_000, 100_000, 100_000]).kind).toBe('slower');
    expect(trendOf(Array.from({ length: 500 }, (_, i) => 100_000 + (i % 2) * 1000)).kind).toBe(
      'same',
    );
  });
});

describe('graph points', () => {
  it('has no points for no runs', () => {
    expect(graphPoints([], 320, 150, 12)).toEqual([]);
  });

  it('centres one run, spans two runs and stays inside the box for 500', () => {
    expect(graphPoints([60_000], 320, 150, 12)).toEqual([{ x: 160, y: 75 }]);
    const two = graphPoints([60_000, 50_000], 320, 150, 12);
    expect(two).toHaveLength(2);
    expect(two[0]).toEqual({ x: 12, y: 12 }); // slower is at the top
    expect(two[1]).toEqual({ x: 308, y: 138 }); // faster is at the bottom

    const many = graphPoints(Array.from({ length: 500 }, (_, i) => 1000 + (i % 37) * 10), 320, 150, 10);
    expect(many).toHaveLength(500);
    for (const p of many) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
      expect(p.x).toBeGreaterThanOrEqual(10);
      expect(p.x).toBeLessThanOrEqual(310);
      expect(p.y).toBeGreaterThanOrEqual(10);
      expect(p.y).toBeLessThanOrEqual(140);
    }
  });

  it('draws a flat line when every run has the same time', () => {
    expect(graphPoints([5, 5, 5], 320, 150, 15).map((p) => p.y)).toEqual([75, 75, 75]);
  });

  it('draws an improving (falling) time as a falling line, and a worsening time as a rising one', () => {
    // SVG y grows downward, so a falling time must make each point lower on screen.
    const faster = graphPoints([90_000, 80_000, 70_000], 320, 150, 12).map((p) => p.y);
    expect(faster[0]).toBeLessThan(faster[1]);
    expect(faster[1]).toBeLessThan(faster[2]);
    const slower = graphPoints([70_000, 80_000, 90_000], 320, 150, 12).map((p) => p.y);
    expect(slower[0]).toBeGreaterThan(slower[1]);
    expect(slower[1]).toBeGreaterThan(slower[2]);
  });
});

describe('times for a chosen region and level', () => {
  it('filters in recorded order', () => {
    const data: StatsData = {
      ...emptyStats(),
      runs: [
        { region: 'europe', level: 'easy', totalMs: 61, misses: 0 },
        { region: 'africa', level: 'easy', totalMs: 99, misses: 0 },
        { region: 'europe', level: 'easy', totalMs: 55, misses: 0 },
        { region: 'europe', level: 'hard', totalMs: 70, misses: 0 },
      ],
    };
    expect(timesFor(data, 'europe', 'easy')).toEqual([61, 55]);
    expect(timesFor(data, 'africa', 'hard')).toEqual([]);
  });
});
