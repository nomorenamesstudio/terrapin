import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const PLAYABLE =
  'AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA'.split(
    ' ',
  );

describe('flags', () => {
  it('ships a flag file for every playable code', () => {
    for (const code of PLAYABLE)
      expect(existsSync(`public/flags/${code.toLowerCase()}.svg`), code).toBe(true);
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
