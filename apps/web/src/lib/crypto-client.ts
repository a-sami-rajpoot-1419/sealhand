import type { SealedShare, WorkerReply, WorkerRequest } from '@/workers/crypto.worker';

export class SealError extends Error {
  override readonly name = 'SealError';
}

/** Encrypts off the main thread, so the page stays responsive. Aborting stops it at once. */
export function sealInWorker(
  request: WorkerRequest,
  onProgress: (bytes: number) => void,
  signal: AbortSignal,
): Promise<SealedShare> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/crypto.worker.ts', import.meta.url), {
      type: 'module',
    });
    const finish = (settle: () => void): void => {
      signal.removeEventListener('abort', stop);
      worker.terminate();
      settle();
    };
    const stop = (): void => {
      finish(() => {
        reject(signal.reason as Error);
      });
    };
    signal.addEventListener('abort', stop, { once: true });
    worker.onerror = () => {
      finish(() => {
        reject(new SealError('worker'));
      });
    };
    worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      if (data.kind === 'progress') onProgress(data.bytes);
      else if (data.kind === 'done') {
        finish(() => {
          resolve(data.result);
        });
      } else {
        finish(() => {
          reject(new SealError(data.code));
        });
      }
    };
    worker.postMessage(request);
  });
}
