import type { Job, Keys, Reply } from './job.ts';

const WORKERS = {
  sealhand: () => new Worker(new URL('./sealhand.worker.ts', import.meta.url), { type: 'module' }),
  hat: () => new Worker(new URL('./hat.worker.ts', import.meta.url), { type: 'module' }),
  webcrypto: () =>
    new Worker(new URL('./webcrypto.worker.ts', import.meta.url), { type: 'module' }),
};
export type Method = keyof typeof WORKERS;

/** A new worker for each run, because visitors come with nothing warmed up. */
async function measure(method: Method, operation: Job['operation'], keys: Keys): Promise<Reply> {
  const worker = WORKERS[method]();
  const next = (): Promise<unknown> =>
    new Promise((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<unknown>) => {
        resolve(data);
      };
      worker.onerror = ({ message }) => {
        reject(new Error(message));
      };
    });
  try {
    await next();
    const file = document.querySelector('input')?.files?.[0] ?? null;
    const reply = next();
    worker.postMessage({ operation, file, keys } satisfies Job);
    const result = (await reply) as Reply | { error: string };
    if ('error' in result) throw new Error(`${method} ${operation}: ${result.error}`);
    return result;
  } finally {
    worker.terminate();
  }
}

declare global {
  interface Window {
    measure: typeof measure;
  }
}
window.measure = measure;
