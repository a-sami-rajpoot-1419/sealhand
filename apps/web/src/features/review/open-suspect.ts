import {
  decryptMetadata,
  type FileMetadata,
  fromBase64Url,
  isText,
  openReportKey,
} from '@sealhand/crypto';
import type { ReviewResponse } from '@sealhand/shared';
import { api } from '@/lib/api';
import { runCrypto } from '@/lib/crypto-client';

export interface Suspect {
  metadata: FileMetadata;
  file: Blob;
  /** The start of a text. Null for anything else, which is never shown here. */
  text: string | null;
}

/** Either the operator's key is wrong, or no reporter sent a key that fits. */
export class NothingOpens extends Error {
  override readonly name = 'NothingOpens';
}

const TEXT_SHOWN = 5000;

/** Tries each shared key, because anyone can send a wrong one. `reportKey` never leaves this page. */
async function unlock(review: ReviewResponse, reportKey: string) {
  const { sealedMetadata, shareId, reports } = review;
  for (const { sealedKey } of reports) {
    if (sealedKey === null || sealedMetadata === null) continue;
    try {
      const identity = await openReportKey(fromBase64Url(sealedKey), shareId, reportKey);
      const metadata = await decryptMetadata(fromBase64Url(sealedMetadata), identity);
      return { identity, metadata };
    } catch {
      // This one was wrong or made for something else. Another reporter's may still open it.
    }
  }
  throw new NothingOpens();
}

export async function openSuspect(review: ReviewResponse, reportKey: string): Promise<Suspect> {
  const { identity, metadata } = await unlock(review, reportKey.trim());
  const parts: Blob[] = [];
  for (let part = 0; part < (review.partCount ?? 0); part++) parts.push(await api.reviewPart(part));
  const plain = await runCrypto('decrypt', { body: new Blob(parts), identity, metadata });
  await api.finishReading();
  const readable = isText(metadata) || metadata.type.startsWith('text/');
  const text = readable ? (await plain.text()).slice(0, TEXT_SHOWN) : null;
  return { metadata, file: plain, text };
}
