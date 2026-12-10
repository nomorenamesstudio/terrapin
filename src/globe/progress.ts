// Download progress for the Cork textures. One loading screen is on screen at a time, so a
// single listener is enough (shortcut: a second concurrent loader would need its own).
let listener: ((fraction: number) => void) | null = null;

export function onLoadProgress(cb: ((fraction: number) => void) | null): void {
  listener = cb;
}

type Part = { loaded: number; total: number };

/** Sums several downloads into one 0..1 fraction. */
export function createTracker(): { add(): Part; read(res: Response, part: Part): Promise<Blob> } {
  const parts: Part[] = [];
  const report = (): void => {
    const total = parts.reduce((n, p) => n + p.total, 0);
    if (total > 0) listener?.(Math.min(1, parts.reduce((n, p) => n + p.loaded, 0) / total));
  };
  return {
    add(): Part {
      const part = { loaded: 0, total: 0 };
      parts.push(part);
      return part;
    },
    async read(res: Response, part: Part): Promise<Blob> {
      part.total = Number(res.headers.get('content-length')) || 0;
      if (!res.body) return res.blob();
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        part.loaded += value.length;
        report();
      }
      return new Blob(chunks as BlobPart[], { type: res.headers.get('content-type') ?? '' });
    },
  };
}
