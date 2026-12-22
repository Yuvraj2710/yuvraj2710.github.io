// Runs the header simulation off the main thread and draws into an OffscreenCanvas.
import { createHost, type HostMessage } from '../lib/flow-host.ts';

const scope = self as unknown as { postMessage: (m: unknown) => void; onmessage: ((e: MessageEvent<HostMessage>) => void) | null };
const handle = createHost(
  (w, h) => new OffscreenCanvas(w, h),
  (reply) => scope.postMessage(reply),
);
scope.onmessage = (e) => handle(e.data);
