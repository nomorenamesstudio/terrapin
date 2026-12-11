import { describe, expect, it } from 'vitest';
import {
  CARD,
  INSET,
  WORLD_MAP,
  bandRect,
  worldBand,
  flatProject,
  insetCentres,
  layoutWorldMarks,
  partitionMarks,
  worldCardMode,
} from '../src/ui/share';

describe('share card insets', () => {
  const point = (x: number, y: number, visible = true) => ({ x, y, visible });

  it('treats a near-side flag outside the drawn globe as off-card', () => {
    const marks = [
      point(540, 500), // Europe, on the card
      point(540, 1400), // near side, but below the 1350 px globe band
      point(-4, 300), // near side, but past the left edge
      point(540, 500, false), // far side, inside the frame
    ];
    const { inside, outside } = partitionMarks(marks);
    expect(inside).toEqual([marks[0]]);
    expect(outside).toEqual([marks[1], marks[2], marks[3]]);
  });

  it('draws World flat with no insets, and every other region on the globe', () => {
    expect(worldCardMode('world')).toBe('flat');
    for (const region of ['europe', 'africa', 'americas', 'asia'] as const)
      expect(worldCardMode(region)).toBe('globe');
  });

  it('splits the flat world map into two stacked halves cut at 25 W and 155 E', () => {
    expect(worldBand(0)).toBe(0); // Europe and Africa on top
    expect(worldBand(150)).toBe(0); // Australia's east coast
    expect(worldBand(178)).toBe(1); // Fiji, with the Pacific and the Americas below
    expect(worldBand(-75)).toBe(1);
    const top = bandRect(0);
    const bottom = bandRect(1);
    expect(top.y + top.height).toBeLessThan(bottom.y);
    expect(flatProject([-25, WORLD_MAP.top])).toEqual({ x: top.x, y: top.y });
    expect(flatProject([65, WORLD_MAP.bottom])).toEqual({
      x: top.x + top.width / 2,
      y: top.y + top.height,
    });
    // across the antimeridian the bottom half stays continuous
    const west = flatProject([179, 0]).x;
    const east = flatProject([-179, 0]).x;
    expect(east - west).toBeCloseTo((2 / 180) * WORLD_MAP.width, 6);
    // a point just past a half's edge lands just outside it, never across the map
    expect(flatProject([-26, 0], 0).x).toBeLessThan(top.x);
  });

  it('lays out all 197 World marks inside the half, apart and deterministically', () => {
    // A worst case for the layout: every flag planted at the same point.
    const marks = Array.from({ length: 197 }, (_, i) => ({ code: `C${i}`, x: 500, y: 400 }));
    const area = bandRect(0);
    const a = layoutWorldMarks(marks, area);
    const b = layoutWorldMarks(marks, area);
    expect(a).toEqual(b);
    expect(a).toHaveLength(197);
    for (const p of a) {
      expect(p.x).toBeGreaterThanOrEqual(area.x);
      expect(p.x).toBeLessThanOrEqual(area.x + area.width);
      expect(p.y).toBeGreaterThanOrEqual(area.y + WORLD_MAP.pinHeight);
      expect(p.y).toBeLessThanOrEqual(area.y + area.height);
    }
    for (let i = 0; i < a.length; i++)
      for (let j = i + 1; j < a.length; j++)
        expect(Math.hypot(a[i].x - a[j].x, a[i].y - a[j].y)).toBeGreaterThanOrEqual(
          WORLD_MAP.gap - 0.001,
        );
  });

  it('leaves a lone mark exactly where it was planted', () => {
    expect(layoutWorldMarks([{ code: 'NZ', x: 1040, y: 300 }])).toEqual([
      { code: 'NZ', x: 1040, y: 300 },
    ]);
  });

  it('lays out up to four insets in a centered row clear of the text', () => {
    expect(insetCentres(0)).toEqual([]);
    expect(insetCentres(1)[0].x).toBe(CARD.width / 2);
    for (const n of [1, 2, 3, 4, 9]) {
      const slots = insetCentres(n);
      expect(slots).toHaveLength(Math.min(n, INSET.max));
      for (let i = 0; i < slots.length; i++) {
        expect(slots[i].x - INSET.radius).toBeGreaterThanOrEqual(0);
        expect(slots[i].x + INSET.radius).toBeLessThanOrEqual(CARD.width);
        expect(slots[i].y - INSET.radius).toBeGreaterThanOrEqual(0);
        expect(slots[i].y + INSET.radius).toBeLessThan(CARD.globeHeight);
        if (i > 0) expect(slots[i].x - slots[i - 1].x).toBeGreaterThanOrEqual(INSET.diameter);
      }
    }
  });
});
