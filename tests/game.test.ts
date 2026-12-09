import { describe, expect, it, afterEach } from 'vitest';
import { shuffle } from '../src/game/rng';
import { RULES, parseParams } from '../src/game/rules';
import { commit, elapsedMs, formatTime, splitFlagCount, startRun } from '../src/game/run';
import { correctMarks, createRecorder, replayDurationMs, viewAt } from '../src/game/replay';
import { loadBest, saveBest } from '../src/game/storage';
import type { Replay } from '../src/game/replay';

const CODES =
  'AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA'.split(
    ' ',
  );
const rules = RULES.medium;

describe('shuffle', () => {
  it('is deterministic per seed; different seeds differ', () => {
    const a = ['DE', 'FR', 'IT', 'ES', 'PL', 'NO', 'SE', 'GB'];
    expect(shuffle(a, 'seed-1')).toEqual(shuffle([...a], 'seed-1'));
    expect(shuffle(a, 'seed-1')).not.toEqual(shuffle(a, 'seed-2'));
    expect(shuffle(a, 'seed-1')).not.toEqual(a); // with 8 items, coincidence is ~1/40000
    expect(a).toEqual(['DE', 'FR', 'IT', 'ES', 'PL', 'NO', 'SE', 'GB']); // input untouched
  });

  it('orders the full 46-code set identically for one seed', () => {
    expect(shuffle(CODES, 'daily')).toEqual(shuffle(CODES, 'daily'));
  });
});

describe('parseParams', () => {
  it('reads seed, level, region and validated extras', () => {
    expect(parseParams('?seed=abc&level=hard&region=africa')).toEqual({
      seed: 'abc',
      level: 'hard',
      region: 'africa',
      extras: null,
    });
    expect(parseParams('seed=x&level=medium')).toEqual({
      seed: 'x',
      level: 'medium',
      region: null,
      extras: null,
    });
    expect(parseParams('?extras=va,tw').extras).toEqual(['VA', 'TW']);
    expect(parseParams('?extras=').extras).toEqual([]);
    expect(parseParams('?extras=<img%20src=x>,ps').extras).toEqual(['PS']);
    // Crimea is a saved setting, never a share-link parameter.
    expect(parseParams('?crimea=russia')).toEqual({
      seed: null,
      level: 'easy',
      region: null,
      extras: null,
    });
  });

  it('falls back to no seed and easy on bad or missing level params', () => {
    expect(parseParams('')).toEqual({ seed: null, level: 'easy', region: null, extras: null });
    expect(parseParams('?level=bogus&seed=')).toEqual({
      seed: null,
      level: 'easy',
      region: null,
      extras: null,
    });
    expect(parseParams('?level=normal')).toEqual({
      seed: null,
      level: 'easy',
      region: null,
      extras: null,
    }); // renamed to medium
  });

  it('falls back to Europe on an unknown region, and leaves it absent otherwise', () => {
    expect(parseParams('?region=mars').region).toBe('europe');
    expect(parseParams('?region=world').region).toBe('world');
    expect(parseParams('?region=').region).toBeNull();
  });

  it('caps the seed at 64 characters', () => {
    expect(parseParams('?seed=' + 'x'.repeat(100)).seed).toHaveLength(64);
  });
});

describe('RULES', () => {
  it('ties microstate enlargement to the difficulty', () => {
    expect(RULES.easy.enlargeMicrostates).toBe(true);
    expect(RULES.medium.enlargeMicrostates).toBe(true);
    expect(RULES.hard.enlargeMicrostates).toBe(false);
    expect(RULES.easy.showBorders).toBe(true);
    expect(RULES.hard.showBorders).toBe(false);
    expect(RULES.easy.showPieceName).toBe(true);
    expect(RULES.medium.showPieceName).toBe(false);
  });
});

describe('run state', () => {
  it('sorts codes before shuffling, so input order never matters', () => {
    expect(startRun([...CODES].reverse(), 's', 0).order).toEqual(startRun(CODES, 's', 0).order);
    expect(startRun(CODES, 's', 0).order).toEqual(shuffle([...CODES].sort(), 's'));
  });

  it('adds 2000 ms on a wrong commit and keeps the index; null hit is wrong', () => {
    const s = startRun(['DE', 'FR', 'IT'], 's', 1000);
    const wrong = commit(s, 'XX', rules, 1500);
    expect(wrong.correct).toBe(false);
    expect(wrong.state.penaltyMs).toBe(2000);
    expect(wrong.state.index).toBe(0);
    expect(wrong.state.misses).toBe(1);
    const nullHit = commit(s, null, rules, 1600);
    expect(nullHit.correct).toBe(false);
    expect(nullHit.state.penaltyMs).toBe(2000);
    expect(nullHit.state.index).toBe(0);
  });

  it('advances the index on the expected country only', () => {
    const s = startRun(['DE', 'FR', 'IT'], 's', 1000);
    const first = commit(s, s.order[0], rules, 1200);
    expect(first.correct).toBe(true);
    expect(first.state.index).toBe(1);
    const second = commit(first.state, s.order[1], rules, 1300);
    expect(second.correct).toBe(true);
    expect(second.state.index).toBe(2);
  });

  it('records splits at 10, 20, 30, 40 and 46, and finishes with total time', () => {
    let s = startRun(CODES, 's', 0);
    let now = 0;
    for (let i = 0; i < 46; i++) {
      s = commit(s, s.order[i], rules, (now += 1000)).state;
    }
    expect(s.splits).toEqual([10000, 20000, 30000, 40000, 46000]);
    expect(s.finishedMs).toBe(46000);
    expect(s.index).toBe(46);
  });

  it('counts penalties into the running and final time', () => {
    let s = startRun(['DE', 'FR'], 's', 0);
    s = commit(s, 'XX', rules, 1000).state; // +2000
    expect(elapsedMs(s, 2500)).toBe(4500);
    s = commit(s, s.order[0], rules, 3000).state;
    s = commit(s, s.order[1], rules, 4000).state;
    expect(s.finishedMs).toBe(6000); // 4000 - 0 + 2000 penalty
  });

  it('changes nothing after the run is finished', () => {
    let s = startRun(['DE'], 's', 0);
    s = commit(s, s.order[0], rules, 500).state;
    const after = commit(s, 'XX', rules, 99999);
    expect(after.state).toBe(s); // same object, nothing changed
    expect(after.correct).toBe(false);
  });

  it('formats time as m:ss.t', () => {
    expect(formatTime(0)).toBe('0:00.0');
    expect(formatTime(61234)).toBe('1:01.2');
    expect(formatTime(59999)).toBe('0:59.9');
    expect(formatTime(60000)).toBe('1:00.0');
  });

  it('labels the last split with the region total, not a hardcoded 46', () => {
    expect(splitFlagCount(0, 46)).toBe(10);
    expect(splitFlagCount(4, 46)).toBe(46);
    expect(splitFlagCount(19, 197)).toBe(197);
    expect(splitFlagCount(0, 5)).toBe(5);
  });
});

describe('replay', () => {
  it('rate-limits view samples, skips unchanged ones, and a commit stores the current view', () => {
    const rec = createRecorder();
    const A = { lon: 15, lat: 52, zoom: 1.5 };
    const B = { lon: 16, lat: 52, zoom: 1.5 };
    const C = { lon: 17, lat: 52, zoom: 1.5 };
    const D = { lon: 18, lat: 52, zoom: 1.5 };
    rec.view(0, A); // recorded
    rec.view(30, B); // changed, but only 30 ms after the last sample: rate-skipped
    rec.view(80, C); // 80 ms after the last sample: recorded
    rec.view(90, C); // unchanged since the last sample: skipped
    rec.commit(95, 'DE'); // always stores the current view, then the commit
    rec.view(96, D); // rate-skipped as a sample...
    rec.commit(100, 'FR'); // ...but still the current view when the next commit lands
    const replay = rec.finish('seed', 'easy', 'europe', 60000);
    expect(replay.views).toEqual([
      [0, 15, 52, 1.5],
      [80, 17, 52, 1.5],
      [95, 17, 52, 1.5],
      [100, 18, 52, 1.5],
    ]);
    expect(replay.commits).toEqual([
      [95, 'DE'],
      [100, 'FR'],
    ]);
    expect(replay.v).toBe(1);
  });

  it('interpolates linearly and takes the short way across the antimeridian', () => {
    const replay: Replay = {
      v: 1,
      seed: 's',
      level: 'easy',
      region: 'europe',
      totalMs: 100,
      views: [
        [0, 179, 0, 1],
        [100, -179, 0, 3],
      ],
      commits: [],
    };
    const mid = viewAt(replay, 50);
    // the short way: 2 degrees across the antimeridian, sign of 180 is a convention
    expect(Math.abs(mid.lon)).toBeCloseTo(180, 6);
    expect(mid.lat).toBeCloseTo(0, 6);
    expect(mid.zoom).toBeCloseTo(2, 6);
    expect(viewAt(replay, -10)).toEqual({ lon: 179, lat: 0, zoom: 1 }); // before the start
    expect(viewAt(replay, 999)).toEqual({ lon: -179, lat: 0, zoom: 3 }); // after the end
  });

  it('replaying a recorded run through commit reproduces the recorded total', () => {
    const rec = createRecorder();
    let state = startRun(CODES, 'demo', 0);
    let t = 0;
    const step = (hit: string | null, dt: number): void => {
      t += dt;
      state = commit(state, hit, RULES.easy, t).state;
      rec.commit(t, hit);
    };
    step('XX', 500); // one miss, +2000
    for (let i = 0; i < 46; i++) step(state.order[i], 1000);
    const replay = rec.finish('demo', 'easy', 'europe', state.finishedMs!);

    let replayed = startRun(CODES, 'demo', 0);
    for (const [time, hit] of replay.commits)
      replayed = commit(replayed, hit, RULES.easy, time).state;
    expect(replayed.finishedMs).toBe(replay.totalMs);
    expect(replayed.misses).toBe(1);
  });

  it('marks the correct commits with the view recorded at commit time', () => {
    const replay: Replay = {
      v: 1,
      seed: 's',
      level: 'easy',
      region: 'europe',
      totalMs: 150,
      views: [
        [0, 10, 50, 1.5],
        [100, 20, 40, 2],
        [150, 20, 40, 2],
      ],
      commits: [
        [50, 'XX'], // a miss is not planted
        [100, 'DE'],
        [150, 'FR'],
      ],
    };
    expect(correctMarks(replay, ['DE', 'FR'])).toEqual([
      { code: 'DE', at: [20, 40], t: 100 },
      { code: 'FR', at: [20, 40], t: 150 },
    ]);
  });

  it('plays for the recorded wall time, leaving the penalties to the timer', () => {
    const replay: Replay = {
      v: 1,
      seed: 's',
      level: 'easy',
      region: 'europe',
      totalMs: 2100, // 100 ms wall plus one 2 s miss
      views: [
        [0, 15, 52, 1.5],
        [100, 15, 52, 1.5],
      ],
      commits: [[100, 'DE']],
    };
    expect(replayDurationMs(replay)).toBe(100);
    expect(replayDurationMs({ ...replay, views: [] })).toBe(0);
  });
});

describe('storage', () => {
  const KEY = 'terrapin.best.easy';
  const fakeReplay = (totalMs: number, region: 'europe' | 'africa' = 'europe'): Replay => ({
    v: 1,
    seed: 's',
    level: 'easy',
    region,
    totalMs,
    views: [[0, 15, 52, 1.5]],
    commits: [[1, 'DE']],
  });
  const withStore = (store: unknown, run: () => void): void => {
    const had = 'localStorage' in globalThis;
    const before = (globalThis as Record<string, unknown>).localStorage;
    (globalThis as Record<string, unknown>).localStorage = store;
    try {
      run();
    } finally {
      if (had) (globalThis as Record<string, unknown>).localStorage = before;
      else delete (globalThis as Record<string, unknown>).localStorage;
    }
  };

  afterEach(() => {
    delete (globalThis as Record<string, unknown>).localStorage;
  });

  it('returns null/false when storage throws or holds junk', () => {
    const bomb = {
      getItem: (): string => {
        throw new Error('blocked');
      },
      setItem: (): void => {
        throw new Error('blocked');
      },
    };
    withStore(bomb, () => {
      expect(loadBest('europe', 'easy')).toBeNull();
      expect(saveBest(fakeReplay(5000))).toBe(false);
    });
    const junk: Record<string, string> = {};
    const junkStore = { getItem: (k: string): string | null => junk[k] ?? null, setItem: (k: string, v: string): void => void (junk[k] = v) };
    withStore(junkStore, () => {
      junk[KEY] = 'not json at all';
      expect(loadBest('europe', 'easy')).toBeNull();
      junk[KEY] = JSON.stringify({ v: 2, seed: 's', totalMs: 'fast' });
      expect(loadBest('europe', 'easy')).toBeNull();
      expect(saveBest(fakeReplay(5000))).toBe(true);
      expect(loadBest('europe', 'easy')?.totalMs).toBe(5000);
    });
  });

  it('keeps the faster personal best and never overwrites with a slower one', () => {
    const store: Record<string, string> = {};
    withStore(
      { getItem: (k: string): string | null => store[k] ?? null, setItem: (k: string, v: string): void => void (store[k] = v) },
      () => {
        expect(saveBest(fakeReplay(60000))).toBe(true);
        expect(saveBest(fakeReplay(70000))).toBe(false); // slower: not saved
        expect(loadBest('europe', 'easy')?.totalMs).toBe(60000);
        expect(saveBest(fakeReplay(50000))).toBe(true); // faster: saved
        expect(loadBest('europe', 'easy')?.totalMs).toBe(50000);
      },
    );
  });

  it('keeps a best per region and leaves the legacy key as Europe\'s', () => {
    const store: Record<string, string> = {};
    withStore(
      { getItem: (k: string): string | null => store[k] ?? null, setItem: (k: string, v: string): void => void (store[k] = v) },
      () => {
        expect(saveBest(fakeReplay(70000, 'africa'))).toBe(true);
        expect(store['terrapin.best.africa.easy']).toBeTruthy();
        expect(store[KEY]).toBeUndefined(); // Africa never writes Europe's legacy slot
        expect(loadBest('europe', 'easy')).toBeNull();
        expect(loadBest('africa', 'easy')?.totalMs).toBe(70000);

        // existing v1 entries are Europe's, and Europe keeps writing that slot
        store[KEY] = JSON.stringify({ ...fakeReplay(90000), region: undefined });
        expect(loadBest('europe', 'easy')?.totalMs).toBe(90000);
        expect(loadBest('europe', 'easy')?.region).toBe('europe');
        expect(saveBest(fakeReplay(80000))).toBe(true);
        expect(JSON.parse(store[KEY]).totalMs).toBe(80000);
        expect(store['terrapin.best.europe.easy']).toBeUndefined();
      },
    );
  });

  it('accepts a medium best and rejects the retired normal level', () => {
    const store: Record<string, string> = {};
    withStore(
      { getItem: (k: string): string | null => store[k] ?? null, setItem: (k: string, v: string): void => void (store[k] = v) },
      () => {
        store['terrapin.best.medium'] = JSON.stringify({ ...fakeReplay(60000), level: 'medium' });
        expect(loadBest('europe', 'medium')?.totalMs).toBe(60000);
        store['terrapin.best.medium'] = JSON.stringify({ ...fakeReplay(60000), level: 'normal' });
        expect(loadBest('europe', 'medium')).toBeNull();
      },
    );
  });
});
