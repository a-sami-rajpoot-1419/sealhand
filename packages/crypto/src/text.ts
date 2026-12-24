/** A message typed on the page. It is sealed like a file, and shown on the page when opened. */
import { type Bytes, fromUtf8 } from './bytes.ts';
import type { FileMetadata } from './file.ts';

export const TEXT_TYPE = 'application/vnd.sealhand.text';
/** More than this is saved as a file, because a page with it would hardly respond. */
export const MAX_TEXT_BYTES = 256 * 1024;

/** The type comes from the sender, so the size is checked too. */
export const isText = ({ type, size }: Pick<FileMetadata, 'type' | 'size'>): boolean =>
  type === TEXT_TYPE && size <= MAX_TEXT_BYTES;

/** Null when the bytes are not text after all. They can still be saved as a file. */
export function readText(bytes: Bytes): string | null {
  try {
    return fromUtf8(bytes);
  } catch {
    // Not valid UTF-8, which only a hand-made file can be. The caller saves it instead.
    return null;
  }
}
