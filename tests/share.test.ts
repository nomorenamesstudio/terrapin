import { describe, expect, it } from 'vitest';
import { CARD, INSET, insetCentres, partitionMarks } from '../src/ui/share';

describe('share card insets', () => {
  const point = (x: number, y: number, visible = true) => ({ x, y, visible });

  it('treats a near-side flag outside the drawn globe as off-card', () => {
    const marks = [
      point(540, 500), // Europe, on the card
      point(540, 1056), // near side, but below the 1000 px globe band
      point(-4, 300), // near side, but past the left edge
      point(540, 500, false), // far side, inside the frame
    ];
    const { inside, outside } = partitionMarks(marks);
    expect(inside).toEqual([marks[0]]);
    expect(outside).toEqual([marks[1], marks[2], marks[3]]);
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
