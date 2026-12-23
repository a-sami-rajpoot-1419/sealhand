/** What every measured method in the browser is asked to do. */
export interface Job {
  operation: 'encrypt' | 'decrypt' | 'password';
  file: File | null;
  keys: Keys;
}

export interface Keys {
  identity: string;
  recipient: string;
  /** Of the encrypted file. Sealhand checks it while decrypting. */
  digest: string;
  size: number;
  /** For the built-in AES-GCM. */
  aesKey: string;
  password: string;
}

export interface Reply {
  ms: number;
  bytes: number;
}

/** Reads a stream to its end and throws the bytes away, so that saving is not measured. */
export async function drain(stream: ReadableStream<Uint8Array>): Promise<number> {
  let bytes = 0;
  for await (const chunk of stream) bytes += chunk.length;
  return bytes;
}

/** Each worker does one job. The clock starts when its code has loaded. */
export function answer(work: (job: Job) => Promise<number>): void {
  addEventListener('message', ({ data }: MessageEvent<Job>) => {
    const start = performance.now();
    work(data).then(
      (bytes) => {
        postMessage({ ms: performance.now() - start, bytes } satisfies Reply);
      },
      (error: unknown) => {
        postMessage({ error: String(error) });
      },
    );
  });
  postMessage('ready');
}
