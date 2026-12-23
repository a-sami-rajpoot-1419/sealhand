// Control characters, and the invisible ones that reorder text: they can make "exe.fdp" look
// like "pdf.exe" backwards.
const HIDDEN = /[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu;

/** A name chosen by a stranger, made safe to show and to save. */
export function safeFileName(name: string): string {
  const clean = name
    .replace(HIDDEN, '')
    .replace(/[/\\:*?"<>|]/g, '_')
    .replace(/^[. ]+|[. ]+$/g, '');
  return clean || 'file';
}
