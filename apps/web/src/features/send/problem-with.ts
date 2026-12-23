import { formatSize } from '@/lib/format';

export function problemWith(files: File[], limit: number): string | null {
  const [file] = files;
  if (!file) return null;
  if (files.length > 1) return 'Send one file at a time. To send several, zip them first.';
  if (file.size > limit) {
    return `${file.name} is ${formatSize(file.size)}. The limit is ${formatSize(limit)}.`;
  }
  return null;
}
