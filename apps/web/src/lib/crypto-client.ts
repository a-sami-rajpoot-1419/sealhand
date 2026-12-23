import { PING } from '@/workers/operations';
import type {
  Input,
  OperationName,
  Output,
  WorkerReply,
  WorkerRequest,
} from '@/workers/operations';

/** `code` is a CryptoError code or one of ours. `explain` has the words for each. */
export class WorkerError extends Error {
  override readonly name = 'WorkerError';
  readonly code: string;

  constructor(code: string) {
    super(`Crypto worker failed: ${code}`);
    this.code = code;
  }
}

interface RunOptions {
  signal?: AbortSignal;
  onProgress?: (bytes: number) => void;
  onStarted?: () => void;
  transfer?: Transferable[];
}

const PING_EVERY_MS = 5000;
/** Slow password hashing blocks the worker for some seconds, so a few pings may go unanswered. */
const MAX_UNANSWERED = 6;

/** Runs one operation off the main thread, so the page stays responsive. Aborting stops it. */
export function runCrypto<N extends OperationName>(
  name: N,
  input: Input<N>,
  { signal, onProgress, onStarted, transfer = [] }: RunOptions = {},
): Promise<Output<N>> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason as Error);
      return;
    }
    const worker = new Worker(new URL('../workers/crypto.worker.ts', import.meta.url), {
      type: 'module',
    });
    // Some WebKit versions can freeze a worker for good. Missed pings are counted, not time, so
    // that a computer waking from sleep is not mistaken for that.
    let unanswered = 0;
    const heartbeat = setInterval(() => {
      if (unanswered >= MAX_UNANSWERED) {
        finish();
        reject(new WorkerError('stalled'));
        return;
      }
      unanswered++;
      worker.postMessage(PING);
    }, PING_EVERY_MS);
    const finish = (): void => {
      clearInterval(heartbeat);
      signal?.removeEventListener('abort', stop);
      worker.terminate();
    };
    const stop = (): void => {
      finish();
      reject(signal?.reason as Error);
    };
    signal?.addEventListener('abort', stop, { once: true });
    worker.onerror = () => {
      finish();
      reject(new WorkerError('worker'));
    };
    worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      unanswered = 0;
      if (data.kind === 'alive') return;
      if (data.kind === 'progress') onProgress?.(data.bytes);
      else if (data.kind === 'started') onStarted?.();
      else {
        finish();
        // The worker answers with the output type of the operation it was asked to run.
        if (data.kind === 'done') resolve(data.output);
        else reject(new WorkerError(data.code));
      }
    };
    const request: WorkerRequest = { name, input };
    worker.postMessage(request, transfer);
  });
}
