import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REGION_CODES } from '../src/regions';

const PLAYABLE = REGION_CODES.world;

describe('flags', () => {
  it('ships a flag file for every playable code', () => {
    for (const code of PLAYABLE)
      expect(existsSync(`public/flags/${code.toLowerCase()}.svg`), code).toBe(true);
  });

  it('has one flag per world country and no duplicates', () => {
    expect(PLAYABLE).toHaveLength(197);
    expect(new Set(PLAYABLE.map((c) => c.toLowerCase())).size).toBe(197);
  });

  it('uses the real 4x3 art everywhere except square CH and VA', () => {
    const aspect = (code: string): number => {
      const svg = readFileSync(`public/flags/${code.toLowerCase()}.svg`, 'utf8');
      const m = svg.match(/viewBox="([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)"/);
      expect(m, `${code} has a viewBox`).not.toBeNull();
      return Number(m![3]) / Number(m![4]);
    };
    for (const code of PLAYABLE) {
      const a = aspect(code);
      if (code === 'CH' || code === 'VA') expect(a, code).toBeCloseTo(1, 5);
      else expect(a, code).toBeCloseTo(4 / 3, 2);
    }
  });
});
