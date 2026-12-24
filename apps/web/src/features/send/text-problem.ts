import { MAX_TEXT_BYTES, TEXT_TYPE } from '@sealhand/crypto';
import { formatSize } from '@/lib/format';

export function textProblem(text: string): string | null {
  if (!text.trim()) return 'Type or paste something first.';
  if (new Blob([text]).size > MAX_TEXT_BYTES) {
    return `That is more than ${formatSize(MAX_TEXT_BYTES)} of text. Send it as a file.`;
  }
  return null;
}

/** The name is only seen by a page that does not know this type, and by the age tool. */
export const textAsFile = (text: string): File =>
  new File([text], 'Message.txt', { type: TEXT_TYPE });
