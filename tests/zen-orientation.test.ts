import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lonLatToVec } from '../src/globe/mesh';

// The shader builds its east vector from the position alone; it must be the real east
// of lonLatToVec, or every slope is shaded inside out (oceans look raised).
describe('zen shader orientation', () => {
  const src = readFileSync('src/zen/cork.ts', 'utf8');
  it('uses the true east vector everywhere', () => {
    expect(src).not.toContain('vec3(-p.z, 0.0, p.x)');
    expect(src.match(/vec3\(p\.z, 0\.0, -p\.x\)/g)?.length).toBe(2);
  });
  it('that vector matches the derivative of lonLatToVec', () => {
    for (const [lon, lat] of [[10, 45], [-70, -20], [140, 36], [179, 5]]) {
      const p = lonLatToVec([lon, lat]);
      const a = lonLatToVec([lon + 0.01, lat]);
      const b = lonLatToVec([lon - 0.01, lat]);
      const d = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
      const e = [p[2], 0, -p[0]];
      const dl = Math.hypot(...d);
      const el = Math.hypot(...e);
      for (let i = 0; i < 3; i++) expect(d[i] / dl).toBeCloseTo(e[i] / el, 4);
    }
  });
});
