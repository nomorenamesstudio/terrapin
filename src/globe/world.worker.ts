// Off-main-thread world load: fetch + JSON parse + all geometry, then transfer the
// prepared buffers and a compact copy of the country shapes back.
import type { WorldData } from '../types';
import { compactWorld, prepareGeometry } from './prepare';

type Request = { url: string };
const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<Request>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

function buffersIn(value: unknown, out: Set<ArrayBuffer>): void {
  if (ArrayBuffer.isView(value)) out.add(value.buffer as ArrayBuffer);
  else if (Array.isArray(value)) for (const item of value) buffersIn(item, out);
  else if (value && typeof value === 'object')
    for (const item of Object.values(value)) buffersIn(item, out);
}

ctx.onmessage = async (event: MessageEvent<Request>) => {
  try {
    const response = await fetch(event.data.url);
    if (!response.ok) throw new Error(`map data: HTTP ${response.status}`);
    const data = (await response.json()) as WorldData;
    const geometry = prepareGeometry(data);
    const compact = compactWorld(data);
    const transfer: Transferable[] = [];
    const seen = new Set<ArrayBuffer>();
    buffersIn({ geometry, compact }, seen);
    for (const buffer of seen) transfer.push(buffer);
    ctx.postMessage({ ok: true, geometry, compact }, transfer);
  } catch (error) {
    ctx.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
