import { type Bytes, randomBytes } from '../src/bytes.ts';

/** getRandomValues refuses more than 64 KiB per call. */
export function bigRandom(length: number): Bytes {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i += 65536) out.set(randomBytes(Math.min(65536, length - i)), i);
  return out;
}

export function streamOf(bytes: Uint8Array, chunk = 50_000): ReadableStream<Uint8Array> {
  let at = 0;
  return new ReadableStream({
    pull(controller) {
      if (at >= bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(at, at + chunk));
      at += chunk;
    },
  });
}

export async function collect(stream: ReadableStream<Uint8Array>): Promise<Bytes> {
  return new Uint8Array(await new Response(stream as ReadableStream<Bytes>).arrayBuffer());
}
