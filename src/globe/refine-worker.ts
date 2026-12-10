// Runs refineLongEdges off the main thread, so the loading screen keeps moving while the
// Cork id meshes are built.
import { refineLongEdges } from './refine';

self.onmessage = (e: MessageEvent<{ positions: Float32Array; ids: Float32Array; indices: Uint32Array; maxEdge: number }>) => {
  const { positions, ids, indices, maxEdge } = e.data;
  const out = refineLongEdges(positions, ids, indices, maxEdge);
  (self as unknown as Worker).postMessage(out, [out.positions.buffer, out.ids.buffer, out.indices.buffer]);
};
