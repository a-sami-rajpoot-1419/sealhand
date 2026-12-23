import { AppError } from '@sealhand/shared';

/** The only thing the product needs from a file store, so the provider can change in one place. */
export interface BlobStore {
  put(key: string, body: ReadableStream<Uint8Array>, size: number): Promise<void>;
  get(key: string): Promise<ReadableStream<Uint8Array>>;
  delete(keys: string[]): Promise<void>;
}

export const partKey = (shareId: string, part: number): string => `${shareId}/${part}`;

const BUCKET = 'ciphertext';
/** For an answer to begin. A slow reader may take longer to receive the rest. */
const ANSWER_MS = 15_000;
/** For a whole part to arrive, which a slow sender needs minutes for. */
const UPLOAD_MS = 10 * 60_000;

export function supabaseStore(url: string, secretKey: string): BlobStore {
  const base = `${url}/storage/v1/object`;
  // Only here: Supabase's secret keys are not tokens, and `Authorization` is for tokens.
  const headers = { apikey: secretKey };

  async function request(path: string, init: RequestInit, wait = ANSWER_MS): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(new Error('storage did not answer in time'));
    }, wait);
    let response: Response;
    try {
      response = await fetch(`${base}/${path}`, { ...init, signal: controller.signal });
    } catch (cause) {
      throw new AppError('unavailable', { cause });
    } finally {
      clearTimeout(timer);
    }
    if (response.ok) return response;
    await response.body?.cancel();
    throw new AppError('unavailable', { cause: new Error(`storage status ${response.status}`) });
  }

  return {
    async put(key, body, size) {
      // Fails the upload if the sender's byte count differs from the part it reserved.
      const exact = body.pipeThrough(new FixedLengthStream(size));
      const response = await request(
        `${BUCKET}/${key}`,
        {
          method: 'POST',
          headers: { ...headers, 'content-type': 'application/octet-stream', 'x-upsert': 'true' },
          body: exact,
        },
        UPLOAD_MS,
      );
      await response.body?.cancel();
    },
    async get(key) {
      const { body } = await request(`authenticated/${BUCKET}/${key}`, { headers });
      if (!body) throw new AppError('unavailable');
      return body;
    },
    async delete(keys) {
      const response = await request(BUCKET, {
        method: 'DELETE',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ prefixes: keys }),
      });
      await response.body?.cancel();
    },
  };
}
