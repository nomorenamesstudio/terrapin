import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REGION,
  REGION_CARD,
  REGION_CODES,
  REGION_LABEL,
  REGION_ORDER,
  REGION_START,
  isRegion,
  parseRegion,
} from '../src/regions';

const EUROPE =
  'AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA'.split(
    ' ',
  );

describe('region membership', () => {
  it('world is exactly the 193 UN members plus VA, PS, XK and TW (197 codes)', () => {
    const world = REGION_CODES.world;
    expect(world).toHaveLength(197);
    expect(new Set(world).size).toBe(197);
    for (const code of ['VA', 'PS', 'XK', 'TW']) expect(world).toContain(code);
    // five non-UN territories that also have flags, but must not play
    for (const code of ['EH', 'GL', 'PR', 'HK', 'MO']) expect(world).not.toContain(code);
  });

  it('Europe is exactly the current 46', () => {
    expect([...REGION_CODES.europe].sort()).toEqual([...EUROPE].sort());
  });

  it('has no duplicate code inside a region', () => {
    for (const region of REGION_ORDER) {
      const codes = REGION_CODES[region];
      expect(new Set(codes).size, region).toBe(codes.length);
      for (const code of codes) expect(code, region).toMatch(/^[A-Z]{2}$/);
    }
  });

  it('puts every world country in at least one region, and the four areas add up to world', () => {
    const areas = REGION_ORDER.filter((r) => r !== 'world');
    const seen = new Map<string, string[]>();
    for (const region of areas)
      for (const code of REGION_CODES[region]) {
        const regions = seen.get(code) ?? [];
        regions.push(region);
        seen.set(code, regions);
      }
    for (const code of REGION_CODES.world) expect(seen.has(code), code).toBe(true);
    for (const code of seen.keys()) expect(REGION_CODES.world).toContain(code);
    // only Russia plays in two areas
    const twice = [...seen.entries()].filter(([, regions]) => regions.length > 1);
    expect(twice).toEqual([['RU', ['europe', 'asia']]]);
  });

  it('follows the owner in-between decisions', () => {
    expect(REGION_CODES.europe).toContain('RU');
    expect(REGION_CODES.asia).toContain('RU');
    for (const code of ['TR', 'GE', 'AM', 'AZ', 'KZ']) {
      expect(REGION_CODES.asia, code).toContain(code);
      expect(REGION_CODES.europe, code).not.toContain(code);
    }
    expect(REGION_CODES.europe).toContain('CY');
    expect(REGION_CODES.asia).not.toContain('CY');
    expect(REGION_CODES.africa).toContain('EG');
    expect(REGION_CODES.asia).toContain('PS');
    expect(REGION_CODES.asia).toContain('TW');
  });

  it('has the UN geoscheme counts and includes Central America, the Caribbean and Oceania', () => {
    expect(REGION_CODES.africa).toHaveLength(54);
    expect(REGION_CODES.americas).toHaveLength(35);
    expect(REGION_CODES.asia).toHaveLength(63);
    for (const code of ['GT', 'BZ', 'SV', 'HN', 'NI', 'CR', 'PA', 'CU', 'JM', 'TT', 'GD', 'KN'])
      expect(REGION_CODES.americas, code).toContain(code);
    for (const code of ['AU', 'NZ', 'FJ', 'KI', 'MH', 'FM', 'NR', 'PW', 'PG', 'WS', 'SB', 'TO', 'TV', 'VU'])
      expect(REGION_CODES.asia, code).toContain(code);
  });

  it('has a label, a start view and a card view for every region', () => {
    for (const region of REGION_ORDER) {
      expect(REGION_LABEL[region].length).toBeGreaterThan(0);
      expect(REGION_START[region].zoom).toBeGreaterThan(0);
      expect(REGION_CARD[region].zoom).toBeGreaterThan(0);
    }
    expect(Object.keys(REGION_LABEL).sort()).toEqual([...REGION_ORDER].sort());
  });
});

describe('parseRegion', () => {
  it('reads a valid region, treats absent as null and unknown as Europe', () => {
    expect(parseRegion('africa')).toBe('africa');
    expect(parseRegion('world')).toBe('world');
    expect(parseRegion('asia')).toBe('asia');
    expect(parseRegion(null)).toBeNull();
    expect(parseRegion('')).toBeNull();
    expect(parseRegion('mars')).toBe('europe');
    expect(parseRegion('EUROPE')).toBe('europe');
    expect(DEFAULT_REGION).toBe('europe');
    expect(isRegion('americas')).toBe(true);
    expect(isRegion('america')).toBe(false);
  });
});
