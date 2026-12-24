import { LIMITS, partCount } from '@sealhand/shared';
import { whileWorking } from './activity';
import { api } from './api';

interface Sealed {
  id: string;
  body: Blob;
  sealedMetadata: string;
}

/** Sends the parts of a file whose space is already reserved, then marks it ready. */
export const uploadSealed = (
  sealed: Sealed,
  manageToken: string,
  signal: AbortSignal,
  onProgress: (done: number) => void,
): Promise<void> => whileWorking(upload(sealed, manageToken, signal, onProgress));

async function upload(
  { id, body, sealedMetadata }: Sealed,
  manageToken: string,
  signal: AbortSignal,
  onProgress: (done: number) => void,
): Promise<void> {
  const parts = partCount(body.size);
  for (let part = 0; part < parts; part++) {
    const start = part * LIMITS.partBytes;
    const piece = body.slice(start, start + LIMITS.partBytes);
    await api.uploadPart(id, part, piece, manageToken, signal);
    onProgress((part + 1) / parts);
  }
  await api.completeShare(id, sealedMetadata, manageToken, signal);
}

export const downloadSealed = (...of: Parameters<typeof download>): Promise<Blob> =>
  whileWorking(download(...of));

async function download(
  id: string,
  size: number,
  grantToken: string,
  signal: AbortSignal,
  onProgress: (done: number) => void,
): Promise<Blob> {
  const parts: Blob[] = [];
  const count = partCount(size);
  for (let part = 0; part < count; part++) {
    parts.push(await api.downloadPart(id, part, grantToken, signal));
    onProgress((part + 1) / count);
  }
  return new Blob(parts);
}

/** Frees the space now. If this fails too, the server clears unfinished uploads later. */
export function abandonUpload(id: string, manageToken: string): void {
  api.revokeShare(id, manageToken).catch((error: unknown) => {
    // eslint-disable-next-line no-console -- harmless to the sender, useful when debugging
    console.warn('Could not remove the unfinished upload', error);
  });
}
