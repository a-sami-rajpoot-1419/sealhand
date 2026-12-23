import { AppError } from '@sealhand/shared';

/** The only thing the product needs from a file store, so the provider can change in one place. */
export interface BlobStore {
  put(key: string, body: ReadableStream<Uint8Array>, size: number): Promise<void>;
  get(key: string): Promise<ReadableStream<Uint8Array>>;
  delete(keys: string[]): Promise<void>;
}

export const partKey = (shareId: string, part: number): string => `${shareId}/${part}`;

const BUCKET = 'ciphertext';

export function supabaseStore(url: string, secretKey: string): BlobStore {
  const base = `${url}/storage/v1/object`;
  const headers = { apikey: secretKey, authorization: `Bearer ${secretKey}` };

  async function request(path: string, init: RequestInit): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(`${base}/${path}`, init);
    } catch (cause) {
      throw new AppError('unavailable', { cause });
    }
    if (response.ok) return response;
    await response.body?.cancel();
    throw new AppError('unavailable', { cause: new Error(`storage status ${response.status}`) });
  }

  return {
    async put(key, body, size) {
      // Fails the upload if the sender's byte count differs from the part it reserved.
      const exact = body.pipeThrough(new FixedLengthStream(size));
      const response = await request(`${BUCKET}/${key}`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/octet-stream', 'x-upsert': 'true' },
        body: exact,
      });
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
