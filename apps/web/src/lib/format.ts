const STEP = 1024;

/** Counts in 1024s, as Windows and our own limits do, so "25 MB" means the same everywhere. */
export function formatSize(bytes: number): string {
  if (bytes < STEP) return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes;
  let unit = '';
  for (const next of units) {
    if (value < STEP) break;
    value /= STEP;
    unit = next;
  }
  const rounded = value < 100 ? Math.round(value * 10) / 10 : Math.round(value);
  // A number and its unit stay on one line.
  return `${rounded}\u00a0${unit}`;
}

export function formatDeadline(iso: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((new Date(iso).getTime() - now) / 60_000));
  const count = (value: number, unit: string) => `${value} ${unit}${value === 1 ? '' : 's'}`;
  if (minutes < 90) return count(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  return hours < 48 ? count(hours, 'hour') : count(Math.round(hours / 24), 'day');
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}
