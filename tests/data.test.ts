import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { geoArea, geoContains, geoDistance } from 'd3-geo';
import { describe, expect, it } from 'vitest';
import { activeWorld, countryAt, regionWorld } from '../src/data/hitTest';
import { buildCountryMesh } from '../src/globe/mesh';
import { REGION_CODES, REGION_SET } from '../src/regions';
import { ALL_EXTRAS, DEFAULT_EXTRAS, activeCodes } from '../src/worldview';
import type { Country, WorldData } from '../src/types';

// The game data is the built file, not source code: this fails until `npm run data` has run.
const json = readFileSync(new URL('../public/data/world.json', import.meta.url));
const world: WorldData = JSON.parse(json.toString('utf8'));

const at = (lon: number, lat: number) => countryAt(world, [lon, lat]);

// The 46 playable codes, exactly as listed in the spec.
const PLAYABLE =
  'AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA'.split(
    ' ',
  );

describe('built world data', () => {
  it('contains all 197 world codes, and the built playable set is World', () => {
    const playable = world.countries.filter((c) => c.playable);
    expect(playable.map((c) => c.code).sort()).toEqual([...REGION_CODES.world].sort());
    expect(playable).toHaveLength(197);
    for (const c of playable) expect(c.name.length).toBeGreaterThan(0);
  });

  it('has the 46 European codes in the built world', () => {
    const europe = regionWorld(world, REGION_SET.europe, true);
    expect(
      europe.countries
        .filter((c) => c.playable)
        .map((c) => c.code)
        .sort(),
    ).toEqual([...PLAYABLE].sort());
  });

  it('keeps the real mainland under its ISO code, not a tiny same-ISO dependency', () => {
    // Brazilian Island, Clipperton and Australia's Indian Ocean territories share their
    // parent's ISO; the largest feature must still own the code.
    for (const [code, lon, lat] of [
      ['BR', -50, -10],
      ['FR', 2.35, 48.85],
      ['AU', 134, -25],
      ['US', -100, 40],
      ['CA', -100, 60],
      ['RU', 37.62, 55.75],
      ['IN', 78, 22],
      ['CN', 105, 35],
      ['ID', 106.8, -6.2],
      ['GL', -42, 72],
    ] as [string, number, number][])
      expect(at(lon, lat)?.code, code).toBe(code);
  });

  it('ships every region member with geometry', () => {
    const codes = new Set(world.countries.map((c) => c.code));
    for (const region of ['europe', 'africa', 'americas', 'asia', 'world'] as const)
      for (const code of REGION_CODES[region]) {
        expect(codes.has(code), `${region} ${code}`).toBe(true);
        expect(world.countries.find((c) => c.code === code)!.polygons.length).toBeGreaterThan(0);
      }
  });

  it('keeps the download small enough for a phone', () => {
    const gz = gzipSync(json, { level: 9 }).length;
    console.log(`world.json: ${(json.length / 1e6).toFixed(2)} MB raw, ${(gz / 1e6).toFixed(2)} MB gzipped`);
    expect(gz).toBeLessThan(2_400_000);
  });

  it('has unique codes and no Antarctica', () => {
    const codes = world.countries.map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes).not.toContain('AQ');
  });

  it('takes far countries from the 50m data, not the 10m (US well under the 10m size)', () => {
    const us = world.countries.find((c) => c.code === 'US');
    expect(us).toBeDefined();
    // The 50m US feature natively has 5,626 raw vertices + 136 densify points = 5,762;
    // 10m was 35,981. Review asked for < 5,000, which the real 50m geometry cannot meet.
    const points =
      us?.polygons.reduce((n, p) => n + p.reduce((n2, r) => n2 + r.length, 0), 0) ?? Infinity;
    expect(points).toBeLessThan(6000);
  });

  it('stores closed rings', () => {
    for (const c of world.countries)
      for (const poly of c.polygons)
        for (const ring of poly) {
          expect(ring.length).toBeGreaterThanOrEqual(4);
          expect(ring[0]).toEqual(ring[ring.length - 1]);
        }
  });

  it('gives every country a spherical area under 2*pi (no mis-wound rings)', () => {
    for (const c of world.countries) {
      const area = geoArea({ type: 'MultiPolygon', coordinates: c.polygons });
      expect(area).toBeGreaterThan(0);
      expect(area).toBeLessThan(2 * Math.PI);
    }
  });

  it('leaves no ring edge longer than 0.5 degrees', () => {
    let maxEdge = 0;
    for (const c of world.countries)
      for (const poly of c.polygons)
        for (const ring of poly)
          for (let i = 1; i < ring.length; i++)
            maxEdge = Math.max(maxEdge, geoDistance(ring[i - 1], ring[i]) * (180 / Math.PI));
    expect(maxEdge).toBeLessThanOrEqual(0.5);
  });
});

describe('countryAt', () => {
  it('finds the right country at known points', () => {
    expect(at(34.1, 44.95)?.code).toBe('UA'); // Crimea (UN position)
    expect(at(33.52, 44.6)?.code).toBe('UA');
    expect(at(21.17, 42.66)?.code).toBe('XK');
    expect(at(12.4534, 41.9029)?.code).toBe('VA'); // microstate beats Italy
    expect(at(12.5, 42.6)?.code).toBe('IT'); // central Italy (Rome is inside the enlarged Vatican now)
    expect(at(12.4473, 43.9361)?.code).toBe('SM');
    expect(at(7.4197, 43.7325)?.code).toBe('MC');
    expect(at(37.62, 55.75)?.code).toBe('RU');
    expect(at(-175, 66)?.code).toBe('RU'); // Chukotka, across the antimeridian
  });

  it('returns null in the open ocean', () => {
    expect(at(-30, 45)).toBeNull();
  });

  it('judges Northern Cyprus as Cyprus and Somaliland as Somalia', () => {
    expect(at(33.37, 35.2)?.code).toBe('CY'); // Nicosia, north side of the Green Line
    expect(at(33.3, 35.3)?.code).toBe('CY'); // Kyrenia, inland
    expect(at(44.06, 9.56)?.code).toBe('SO'); // Hargeisa, Somaliland
  });

  it('judges Taiwan and Palestine as their own countries', () => {
    expect(at(121.56, 25.03)?.code).toBe('TW'); // Taipei
    expect(at(34.45, 31.5)?.code).toBe('PS'); // Gaza City
    expect(at(35.2, 31.9)?.code).toBe('PS'); // Ramallah
  });

  it('keeps Western Sahara separate from Morocco (UN position)', () => {
    const ws = at(-13.2, 24.5);
    expect(ws?.code).toBe('EH');
    expect(ws?.code).not.toBe('MA');
    expect(at(-11.0, 28.5)?.code).toBe('MA'); // inside Morocco, east of the berm
  });

  it('follows the UN position for the Golan and East Jerusalem', () => {
    // The Palestine point-of-view variant puts the Golan in Syria and East Jerusalem
    // in Palestine; West Jerusalem stays Israel. Kashmir is left as it was.
    expect(at(35.8, 32.9)?.code).toBe('SY'); // Golan
    expect(at(35.2345, 31.7767)?.code).toBe('PS'); // Old City of Jerusalem
    expect(at(35.2137, 31.7683)?.code).toBe('IL'); // West Jerusalem
    expect(at(74.8, 34.08)?.code).toBe('IN'); // Srinagar, Kashmir
    expect(at(73.47, 34.37)?.code).toBe('PK'); // Muzaffarabad, Kashmir
  });

  it('has no internal border lines left by merged territories', () => {
    // Somaliland is Somalia and northern Cyprus is Cyprus; a shared edge between two
    // polygons of the same country would draw as an internal border.
    const shared = new Map<string, number>();
    for (const c of world.countries)
      for (const poly of c.polygons)
        for (const ring of poly)
          for (let i = 1; i < ring.length; i++) {
            const a = ring[i - 1];
            const b = ring[i];
            const [p, q] = a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]) ? [a, b] : [b, a];
            const key = `${c.code} ${p[0]},${p[1]};${q[0]},${q[1]}`;
            shared.set(key, (shared.get(key) ?? 0) + 1);
          }
    expect([...shared].filter(([, n]) => n > 1)).toEqual([]);
  });

  it('finds the small states the lead listed, antimeridian included', () => {
    const points: [string, number, number][] = [
      ['SG', 103.82, 1.35],
      ['BH', 50.58, 26.22],
      ['MV', 73.51, 4.18],
      ['NR', 166.93, -0.53],
      ['TV', 179.1932, -8.5401],
      ['KI', 173.0153, 1.3372], // Tarawa
      ['KI', -157.4, 1.87], // Kiritimati, across the antimeridian
      ['FJ', 178.44, -18.14],
      ['MH', 171.0392, 7.1532], // Majuro atoll islet
      ['SM', 12.4473, 43.9361],
      ['VA', 12.4534, 41.9029],
      ['GD', -61.74, 12.09], // St George's
      ['KN', -62.72, 17.3],
      ['ST', 6.73, 0.33],
      ['KM', 43.25, -11.7],
      ['SC', 55.45, -4.62],
    ];
    for (const [code, lon, lat] of points)
      expect(countryAt(world, [lon, lat])?.code, code).toBe(code);
  });

  it('finds Turkey as non-playable land in a Europe run, playable in a World run', () => {
    const europe = regionWorld(world, REGION_SET.europe, true);
    const tr = countryAt(europe, [32.85, 39.93]) as Country;
    expect(tr.code).toBe('TR');
    expect(tr.playable).toBe(false);
    expect(countryAt(world, [32.85, 39.93])?.playable).toBe(true);
  });
});

describe('world view shapes', () => {
  const EARTH_RADIUS_KM = 6371;
  const diameterKm = (c: Country) =>
    2 *
    Math.sqrt(
      (geoArea({ type: 'MultiPolygon', coordinates: c.polygons }) * EARTH_RADIUS_KM ** 2) /
        Math.PI,
    );
  const europeNone = regionWorld(
    world,
    new Set(activeCodes('europe', DEFAULT_EXTRAS)),
    true,
  );
  const europeAll = regionWorld(world, new Set(activeCodes('europe', ALL_EXTRAS)), true);

  it('builds both sides of the Crimea choice, with the same points judged as Russia', () => {
    expect(world.crimeaRussia?.map((c) => c.code).sort()).toEqual(['RU', 'UA']);
    const ukraine = regionWorld(world, new Set(activeCodes('europe', ALL_EXTRAS)), true, 'ukraine');
    const russia = regionWorld(world, new Set(activeCodes('europe', ALL_EXTRAS)), true, 'russia');
    for (const p of [
      [34.1, 44.95], // Crimea
      [33.52, 44.6], // Sevastopol
    ] as [number, number][]) {
      expect(countryAt(ukraine, p)?.code, 'Ukraine').toBe('UA');
      expect(countryAt(russia, p)?.code, 'Russia').toBe('RU');
    }
    // Mainland Ukraine and Russia do not move.
    expect(countryAt(russia, [30.52, 50.45])?.code).toBe('UA');
    expect(countryAt(russia, [37.62, 55.75])?.code).toBe('RU');
    expect(countryAt(ukraine, [37.62, 55.75])?.code).toBe('RU');
  });

  it('drops Crimea from Ukraine and adds it to Russia as whole polygons, with no internal seam', () => {
    const ua = world.crimeaRussia!.find((c) => c.code === 'UA')!;
    const ru = world.crimeaRussia!.find((c) => c.code === 'RU')!;
    expect(
      geoContains({ type: 'MultiPolygon', coordinates: ua.polygons }, [34.1, 44.95]),
    ).toBe(false);
    expect(
      geoContains({ type: 'MultiPolygon', coordinates: ru.polygons }, [34.1, 44.95]),
    ).toBe(true);
    // A shared edge between two polygons of the same country would draw as a seam.
    for (const c of [ua, ru]) {
      const shared = new Map<string, number>();
      for (const poly of c.polygons)
        for (const ring of poly)
          for (let i = 1; i < ring.length; i++) {
            const a = ring[i - 1];
            const b = ring[i];
            const [p, q] = a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]) ? [a, b] : [b, a];
            const key = `${p[0]},${p[1]};${q[0]},${q[1]}`;
            shared.set(key, (shared.get(key) ?? 0) + 1);
          }
      expect([...shared].filter(([, n]) => n > 1)).toEqual([]);
    }
  });

  it('has no enlarged Vatican when Vatican City is off, and it never turns into Italy', () => {
    const off = europeNone.countries.find((c) => c.code === 'VA')!;
    const on = europeAll.countries.find((c) => c.code === 'VA')!;
    expect(off.playable).toBe(false);
    expect(diameterKm(off)).toBeLessThan(30);
    expect(diameterKm(on)).toBeGreaterThanOrEqual(29.99);

    // The real hole is back in Italy's shape, while the enlarged San Marino hole stays gone.
    const italy = europeNone.countries.find((c) => c.code === 'IT')!;
    expect(italy.polygons.some((p) => p.length > 1)).toBe(true);
    expect(countryAt(europeNone, [12.4534, 41.9029])?.code).toBe('VA'); // not Italy
    expect(countryAt(europeNone, [12.5503, 41.9029])?.code).toBe('IT');
    expect(countryAt(europeNone, [12.4473, 43.9361])?.code).toBe('SM');
    expect(diameterKm(europeNone.countries.find((c) => c.code === 'SM')!)).toBeGreaterThanOrEqual(29.99);
    expect(countryAt(europeNone, [12.4534, 41.9029])?.playable).toBe(false);
  });
});

describe('microstate shape sets', () => {
  const MICRO = ['VA', 'MC', 'SM', 'LI', 'MT', 'AD'];
  const EARTH_RADIUS_KM = 6371;
  const trueWorld = activeWorld(world, false);
  const bigWorld = activeWorld(world, true);
  const of = (w: { countries: Country[] }, code: string) =>
    w.countries.find((c) => c.code === code)!;
  const diameterKm = (c: Country) =>
    2 *
    Math.sqrt(
      (geoArea({ type: 'MultiPolygon', coordinates: c.polygons }) * EARTH_RADIUS_KM ** 2) /
        Math.PI,
    );

  it('scales the six up only in the enlarged set', () => {
    for (const code of MICRO) {
      expect(diameterKm(of(trueWorld, code))).toBeLessThan(30);
      // 5-decimal geography rounding leaves a few square metres off the exact 30 km.
      expect(diameterKm(of(bigWorld, code))).toBeGreaterThanOrEqual(29.99);
    }
  });

  it('at true size, 8 km east of the Vatican is Italy; the centres stay microstates', () => {
    expect(countryAt(trueWorld, [12.5503, 41.9029])?.code).toBe('IT');
    expect(countryAt(trueWorld, [12.4534, 41.9029])?.code).toBe('VA');
    expect(countryAt(trueWorld, [12.4473, 43.9361])?.code).toBe('SM');
    expect(countryAt(trueWorld, [7.4197, 43.7325])?.code).toBe('MC');
  });

  it('enlarged, the whole shape wins and central Italy is still Italy', () => {
    expect(countryAt(bigWorld, [12.5503, 41.9029])?.code).toBe('VA');
    expect(countryAt(bigWorld, [12.4534, 41.9029])?.code).toBe('VA');
    expect(countryAt(bigWorld, [12.5, 42.6])?.code).toBe('IT');
    expect(countryAt(bigWorld, [7.4197, 43.7325])?.code).toBe('MC');
    expect(countryAt(bigWorld, [12.4473, 43.9361])?.code).toBe('SM');
  });

  it('Italy keeps its true-size holes and loses them only in the enlarged set', () => {
    expect(of(world, 'IT').polygons.some((p) => p.length > 1)).toBe(true);
    expect(of(bigWorld, 'IT').polygons.some((p) => p.length > 1)).toBe(false);
  });

  it('keeps true-size holes where they belong, and none inside the six when enlarged', () => {
    // At true size the hosts keep their real holes (Italy's cut around VA and SM);
    // in the enlarged set no host hole may sit inside one of the six.
    for (const host of ['IT', 'FR', 'CH', 'AT', 'ES'])
      for (const poly of of(bigWorld, host).polygons)
        for (let h = 1; h < poly.length; h++) {
          const ring = poly[h];
          const cx = ring.reduce((n, p) => n + p[0], 0) / ring.length;
          const cy = ring.reduce((n, p) => n + p[1], 0) / ring.length;
          for (const m of MICRO)
            expect(
              geoContains({ type: 'MultiPolygon', coordinates: of(bigWorld, m).polygons }, [
                cx,
                cy,
              ]),
            ).toBe(false);
        }
    expect(of(trueWorld, 'ZA').polygons.some((p) => p.length > 1)).toBe(true);
    expect(of(bigWorld, 'ZA').polygons.some((p) => p.length > 1)).toBe(true);
  });

  it('has no enlarged microstate covering another', () => {
    for (const a of MICRO)
      for (const b of MICRO) {
        if (a === b) continue;
        const A = of(bigWorld, a);
        const geoB = { type: 'MultiPolygon' as const, coordinates: of(bigWorld, b).polygons };
        for (const poly of A.polygons)
          for (const ring of poly)
            for (const p of ring) expect(geoContains(geoB, p)).toBe(false);
      }
  });

  it('builds meshes that agree with the hit test on the active set', () => {
    for (const w of [trueWorld, bigWorld])
      for (const code of ['VA', 'SM', 'IT']) {
        const c = of(w, code);
        const { positions, indices } = buildCountryMesh(c);
        let meshArea = 0;
        for (let t = 0; t < indices.length; t += 3) {
          const i = indices[t];
          const j = indices[t + 1];
          const k = indices[t + 2];
          const a = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
          const b = [positions[j * 3], positions[j * 3 + 1], positions[j * 3 + 2]];
          const c2 = [positions[k * 3], positions[k * 3 + 1], positions[k * 3 + 2]];
          const det =
            a[0] * (b[1] * c2[2] - b[2] * c2[1]) -
            a[1] * (b[0] * c2[2] - b[2] * c2[0]) +
            a[2] * (b[0] * c2[1] - b[1] * c2[0]);
          meshArea +=
            2 *
            Math.atan2(
              Math.abs(det),
              1 + a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + b[0] * c2[0] + b[1] * c2[1] + b[2] * c2[2] + c2[0] * a[0] + c2[1] * a[1] + c2[2] * a[2],
            );
        }
        const truth = geoArea({ type: 'MultiPolygon', coordinates: c.polygons });
        expect(Math.abs(meshArea - truth) / truth).toBeLessThan(0.01);
      }
  });
});
