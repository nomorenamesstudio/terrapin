import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MODE,
  MODE_KEY,
  loadModeChoice,
  loadZenMuted,
  parseModeChoice,
  parseZenLevel,
  saveModeChoice,
  saveZenMuted,
} from '../src/settings';
import {
  clearZenProgress,
  loadZenProgress,
  migrateZenProgress,
  parseZenProgress,
  saveZenProgress,
  zenProgressKey,
  ZEN_PROGRESS_MIGRATED_KEY,
  type ZenProgress,
} from '../src/zen/progress';
import { nextFlag, placeFlag, startZenRun, zenFinished } from '../src/zen/run';
import { noteFrequency, noteStep } from '../src/zen/sound';

const fakeStore = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('mode choice', () => {
  it('defaults to Speedrun and accepts only the two modes', () => {
    expect(DEFAULT_MODE).toBe('speedrun');
    expect(parseModeChoice('speedrun')).toBe('speedrun');
    expect(parseModeChoice('zen')).toBe('zen');
    for (const bad of ['', 'Speedrun', 'normal', null, undefined]) expect(parseModeChoice(bad)).toBe('speedrun');
    expect(parseZenLevel('easy')).toBe('easy');
    expect(parseZenLevel('normal')).toBe('normal');
    expect(parseZenLevel('hard')).toBe('hard');
    for (const bad of ['', 'medium', 'Zen', null]) expect(parseZenLevel(bad)).toBe('easy');
  });

  it('remembers the mode and survives blocked storage', () => {
    vi.stubGlobal('localStorage', fakeStore());
    expect(loadModeChoice()).toBe('speedrun');
    saveModeChoice('zen');
    expect(loadModeChoice()).toBe('zen');
    vi.stubGlobal('localStorage', fakeStore({ [MODE_KEY]: 'nonsense' }));
    expect(loadModeChoice()).toBe('speedrun');
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(loadModeChoice()).toBe('speedrun');
    expect(() => saveModeChoice('zen')).not.toThrow();
  });

  it('remembers mute and defaults to sound on', () => {
    vi.stubGlobal('localStorage', fakeStore());
    expect(loadZenMuted()).toBe(false);
    saveZenMuted(true);
    expect(loadZenMuted()).toBe(true);
    saveZenMuted(false);
    expect(loadZenMuted()).toBe(false);
  });
});

describe('zen run', () => {
  it('shuffles a deterministic order and never adds a penalty', () => {
    const codes = ['FR', 'DE', 'IT'];
    const run = startZenRun(codes, 'seed');
    expect(run.order).toEqual(startZenRun([...codes].reverse(), 'seed').order);
    expect(run.placed).toEqual([]);
    const pin = [2.35, 48.85] as [number, number];
    const placed = placeFlag(run, run.order[0], pin);
    expect(placed).not.toBeNull();
    expect(placed!.placed).toEqual([{ code: run.order[0], pin }]);
    expect(nextFlag(placed!)).toBe(run.order[1]);
    expect(zenFinished(placed!)).toBe(false);
    expect('penaltyMs' in placed!).toBe(false);
    expect('misses' in placed!).toBe(false);
  });

  it('rejects a wrong or ocean placement without changing the run', () => {
    const run = startZenRun(['FR', 'DE'], 'seed');
    expect(placeFlag(run, 'IT', [0, 0])).toBeNull();
    expect(placeFlag(run, null, [0, 0])).toBeNull();
    expect(run.placed).toEqual([]);
  });

  it('finishes after the last flag and has no next flag', () => {
    let run = startZenRun(['FR'], 'seed');
    run = placeFlag(run, run.order[0], [2, 48])!;
    expect(zenFinished(run)).toBe(true);
    expect(nextFlag(run)).toBeNull();
    expect(placeFlag(run, run.order[0], [2, 48])).toBeNull();
  });
});

describe('zen sound notes', () => {
  it('rises through a pentatonic scale and spans the whole run', () => {
    const steps = Array.from({ length: 15 }, (_, i) => noteFrequency(i));
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThan(steps[i - 1]);
    expect(noteStep(0, 44)).toBe(0);
    expect(noteStep(22, 44)).toBe(7);
    expect(noteStep(44, 44)).toBe(14);
    expect(noteStep(1, 0)).toBe(0);
  });
});

describe('zen progress', () => {
  const progress: ZenProgress = {
    v: 1,
    region: 'europe',
    level: 'easy',
    extras: ['VA', 'XK'],
    order: ['FR', 'DE', 'IT'],
    placed: [
      { code: 'FR', pin: [2.35, 48.85] },
      { code: 'DE', pin: [10, 51] },
    ],
  };

  it('keys progress by region, level and the extras set', () => {
    expect(zenProgressKey('europe', 'easy', [])).not.toBe(zenProgressKey('africa', 'easy', []));
    expect(zenProgressKey('europe', 'easy', [])).not.toBe(zenProgressKey('europe', 'normal', []));
    expect(zenProgressKey('europe', 'easy', [])).not.toBe(zenProgressKey('europe', 'easy', ['VA']));
    expect(zenProgressKey('europe', 'easy', ['XK', 'VA'])).toBe(
      zenProgressKey('europe', 'easy', ['VA', 'XK']),
    );
  });

  it('round-trips through storage and clears only its own key', () => {
    vi.stubGlobal('localStorage', fakeStore());
    const key = zenProgressKey('europe', 'easy', ['VA', 'XK']);
    expect(loadZenProgress('europe', 'easy', ['VA', 'XK'])).toBeNull();
    saveZenProgress(progress);
    expect(JSON.parse(localStorage.getItem(key)!)).toMatchObject({ order: progress.order });
    expect(loadZenProgress('europe', 'easy', ['XK', 'VA'])).toEqual(progress);
    clearZenProgress('europe', 'easy', ['VA', 'XK']);
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('rejects junk, a mismatched run and a broken placed prefix', () => {
    const context = ['europe', 'easy', ['VA', 'XK']] as const;
    expect(parseZenProgress('not json', ...context)).toBeNull();
    expect(parseZenProgress('null', ...context)).toBeNull();
    expect(parseZenProgress(JSON.stringify({ ...progress, v: 2 }), ...context)).toBeNull();
    expect(parseZenProgress(JSON.stringify({ ...progress, region: 'africa' }), ...context)).toBeNull();
    expect(parseZenProgress(JSON.stringify({ ...progress, level: 'normal' }), ...context)).toBeNull();
    expect(parseZenProgress(JSON.stringify({ ...progress, extras: ['VA'] }), ...context)).toBeNull();
    expect(parseZenProgress(JSON.stringify({ ...progress, order: ['FR', 'FR'] }), ...context)).toBeNull();
    expect(
      parseZenProgress(
        JSON.stringify({ ...progress, placed: [{ code: 'DE', pin: [10, 51] }] }),
        ...context,
      ),
    ).toBeNull();
    expect(
      parseZenProgress(
        JSON.stringify({ ...progress, placed: [{ code: 'FR', pin: [Infinity, 48] }] }),
        ...context,
      ),
    ).toBeNull();
    expect(
      parseZenProgress(
        JSON.stringify({ ...progress, placed: [{ code: 'FR', pin: [2, 95] }] }),
        ...context,
      ),
    ).toBeNull();
  });

  it('never breaks when storage throws and never touches speedrun keys', () => {
    const store = fakeStore();
    vi.stubGlobal('localStorage', store);
    saveZenProgress(progress);
    expect([...store.data.keys()].every((key) => key.startsWith('terrapin.zen.'))).toBe(true);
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
    expect(loadZenProgress('europe', 'easy', ['VA', 'XK'])).toBeNull();
    expect(() => saveZenProgress(progress)).not.toThrow();
    expect(() => clearZenProgress('europe', 'easy', ['VA', 'XK'])).not.toThrow();
  });
});

describe('zen progress migration', () => {
  const save = (level: string, order: string[]) =>
    JSON.stringify({ v: 1, region: 'europe', level, extras: ['VA', 'XK'], order, placed: [] });

  it('moves old easy to normal and old normal to hard, once', () => {
    const store = fakeStore({
      'terrapin.zen.progress.europe.easy.va-xk': save('easy', ['FR']),
      'terrapin.zen.progress.europe.normal.va-xk': save('normal', ['DE']),
    });
    vi.stubGlobal('localStorage', store);
    migrateZenProgress();
    expect(store.data.has('terrapin.zen.progress.europe.easy.va-xk')).toBe(false);
    expect(JSON.parse(store.data.get('terrapin.zen.progress.europe.normal.va-xk')!)).toMatchObject({
      level: 'normal',
      order: ['FR'],
    });
    expect(JSON.parse(store.data.get('terrapin.zen.progress.europe.hard.va-xk')!)).toMatchObject({
      level: 'hard',
      order: ['DE'],
    });
    expect(store.data.get(ZEN_PROGRESS_MIGRATED_KEY)).toBe('1');

    // New saves written after the migration are left alone.
    store.data.set('terrapin.zen.progress.europe.easy.va-xk', save('easy', ['IT']));
    migrateZenProgress();
    expect(JSON.parse(store.data.get('terrapin.zen.progress.europe.easy.va-xk')!)).toMatchObject({
      level: 'easy',
      order: ['IT'],
    });
  });

  it('never overwrites an existing new-key save', () => {
    const store = fakeStore({
      'terrapin.zen.progress.europe.normal.va-xk': save('normal', ['FR']),
      'terrapin.zen.progress.europe.hard.va-xk': save('hard', ['IT']),
    });
    vi.stubGlobal('localStorage', store);
    migrateZenProgress();
    expect(JSON.parse(store.data.get('terrapin.zen.progress.europe.hard.va-xk')!)).toMatchObject({
      order: ['IT'],
    });
  });

  it('survives a storage that throws', () => {
    vi.stubGlobal('localStorage', {
      get length(): number {
        throw new Error('blocked');
      },
      key: () => {
        throw new Error('blocked');
      },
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
    expect(() => migrateZenProgress()).not.toThrow();
  });
});
