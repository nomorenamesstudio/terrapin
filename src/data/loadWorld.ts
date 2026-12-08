import type { CompactWorld, PreparedGeometry } from '../globe/prepare';
import type { WorldData } from '../types';
import { expandWorld } from './expand';

type WorkerResult =
  | { ok: true; geometry: PreparedGeometry; compact: CompactWorld }
  | { ok: false; error: string };

export async function loadWorld(url: string): Promise<{
  data: WorldData;
  geometry: PreparedGeometry;
}> {
  const worker = new Worker(new URL('../globe/world.worker.ts', import.meta.url), {
    type: 'module',
  });
  const result = await new Promise<WorkerResult>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<WorkerResult>) => resolve(event.data);
    worker.onerror = (event) => reject(new Error(event.message || 'world worker failed'));
    worker.postMessage({ url });
  });
  worker.terminate();
  if (!result.ok) throw new Error(result.error);
  return { data: await expandWorld(result.compact), geometry: result.geometry };
}
