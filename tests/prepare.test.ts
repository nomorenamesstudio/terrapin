import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { countryAt } from '../src/data/hitTest';
import { expandWorld } from '../src/data/expand';
import { compactWorld, prepareGeometry } from '../src/globe/prepare';
import type { LonLat, WorldData } from '../src/types';

const world: WorldData = JSON.parse(
  readFileSync(new URL('../public/data/europe.json', import.meta.url), 'utf8'),
);

describe('worker world preparation', () => {
  it('round-trips every country and point through the compact transfer form', async () => {
    const back = await expandWorld(compactWorld(world));
    expect(back.countries).toEqual(world.countries);
    expect(back.enlargedMicrostates).toEqual(world.enlargedMicrostates);
  });

  it('judges the same spots after the round trip', async () => {
    const back = await expandWorld(compactWorld(world));
    const points: LonLat[] = [
      [14.8, 46.1],
      [-30, 45],
      [12.4534, 41.9029],
      [24.9, 60.2],
      [2.35, 48.85],
    ];
    for (const p of points) {
      expect(countryAt(back, p)?.code ?? null).toBe(countryAt(world, p)?.code ?? null);
    }
  });

  it('builds both microstate shape sets from shared country meshes', () => {
    const prepared = prepareGeometry(world);
    expect(prepared.base.land.positions.length).toBeGreaterThan(0);
    expect(prepared.base.borders.bands).toHaveLength(2);
    expect(prepared.variant).not.toBeNull();
    expect(prepared.variant!.land.positions.length).toBeGreaterThan(0);
  });
});
