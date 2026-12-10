import { describe, expect, it } from 'vitest';
import { createTracker, onLoadProgress } from '../src/globe/progress';

const streamOf = (chunks: number[]): Response =>
  new Response(
    new ReadableStream({
      start(c) {
        for (const n of chunks) c.enqueue(new Uint8Array(n));
        c.close();
      },
    }),
    { headers: { 'content-length': String(chunks.reduce((a, b) => a + b, 0)) } },
  );

describe('download progress', () => {
  it('sums the files into one rising fraction that ends at 1', async () => {
    const seen: number[] = [];
    onLoadProgress((f) => seen.push(f));
    const tracker = createTracker();
    const a = streamOf([10, 10]);
    const b = streamOf([20]);
    const pa = tracker.add();
    const pb = tracker.add();
    const blobs = await Promise.all([tracker.read(a, pa), tracker.read(b, pb)]);
    onLoadProgress(null);
    expect(blobs.map((x) => x.size)).toEqual([20, 20]);
    expect(seen[seen.length - 1]).toBe(1);
    expect([...seen].sort((x, y) => x - y)).toEqual(seen); // never goes backwards
  });
});
