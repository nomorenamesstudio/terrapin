import type { Level, LonLat, View } from '../types';
import type { Region } from '../regions';

export type Replay = {
  v: 1;
  seed: string;
  level: Level;
  region: Region;
  totalMs: number;
  views: [t: number, lon: number, lat: number, zoom: number][];
  commits: [t: number, hit: string | null][];
};

const sameView = (a: View, b: View): boolean =>
  a.lon === b.lon && a.lat === b.lat && a.zoom === b.zoom;

const wrapLon = (lon: number): number => ((((lon + 180) % 360) + 360) % 360) - 180;

/** Records camera states (<= one per 50 ms, unchanged ones skipped) and commits. */
export function createRecorder(): {
  view(t: number, v: View): void;
  commit(t: number, hit: string | null): void;
  finish(seed: string, level: Level, region: Region, totalMs: number): Replay;
  size(): { views: number; commits: number };
} {
  const views: Replay['views'] = [];
  const commits: Replay['commits'] = [];
  let last: View | null = null; // the last recorded sample
  let current: View | null = null; // the latest view passed in, even when rate-skipped
  let lastT = -1;

  return {
    view(t, v) {
      current = { ...v };
      if (last && (sameView(v, last) || t - lastT < 50)) return;
      views.push([t, v.lon, v.lat, v.zoom]);
      last = { ...v };
      lastT = t;
    },
    commit(t, hit) {
      // a commit always stores the current view, even when its sample was rate-skipped
      if (current) {
        views.push([t, current.lon, current.lat, current.zoom]);
        last = { ...current };
        lastT = t;
      }
      commits.push([t, hit]);
    },
    finish(seed, level, region, totalMs) {
      return { v: 1, seed, level, region, totalMs, views, commits };
    },
    size() {
      return { views: views.length, commits: commits.length };
    },
  };
}

/** Linear interpolation between recorded views; longitude goes the short way across ±180. */
export function viewAt(replay: Replay, t: number): View {
  const vs = replay.views;
  if (vs.length === 0) return { lon: 0, lat: 0, zoom: 1 };
  if (t <= vs[0][0]) return { lon: vs[0][1], lat: vs[0][2], zoom: vs[0][3] };
  for (let i = 1; i < vs.length; i++) {
    if (t <= vs[i][0]) {
      const [t0, lon0, lat0, zoom0] = vs[i - 1];
      const [t1, lon1, lat1, zoom1] = vs[i];
      const f = (t - t0) / (t1 - t0 || 1);
      const dLon = ((((lon1 - lon0 + 540) % 360) + 360) % 360) - 180;
      return {
        lon: wrapLon(lon0 + dLon * f),
        lat: lat0 + (lat1 - lat0) * f,
        zoom: zoom0 + (zoom1 - zoom0) * f,
      };
    }
  }
  const last = vs[vs.length - 1];
  return { lon: last[1], lat: last[2], zoom: last[3] };
}

export type ReplayMark = { code: string; at: LonLat; t: number };

/**
 * The recording's wall-clock length: the last recorded view. `totalMs` carries the
 * run's penalties too, so it is the timer's end value, not the playback duration.
 */
export function replayDurationMs(replay: Replay): number {
  return replay.views.length > 0 ? replay.views[replay.views.length - 1][0] : 0;
}

/**
 * The flags a replay plants, in order: every commit whose hit is the next expected
 * country, placed at the camera position recorded for that commit.
 */
export function correctMarks(replay: Replay, order: readonly string[]): ReplayMark[] {
  const marks: ReplayMark[] = [];
  let index = 0;
  for (const [t, hit] of replay.commits) {
    if (hit === null || hit !== order[index]) continue;
    const view = viewAt(replay, t);
    marks.push({ code: hit, at: [view.lon, view.lat], t });
    index += 1;
  }
  return marks;
}
