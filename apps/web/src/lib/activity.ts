/** When someone last did something here, shared by all tabs of this browser. */
const KEY = 'last-active';
const WRITE_EVERY_MS = 5000;

let last = 0;
let written = 0;
let work = 0;

function shared(): number {
  try {
    return Number(localStorage.getItem(KEY) ?? 0);
  } catch {
    // Storage is blocked, so each tab only knows about itself.
    return 0;
  }
}

/** Zero when nothing is known yet. */
export const lastActive = (): number => Math.max(last, shared());

export function markActive(now = Date.now()): void {
  last = now;
  if (now - written < WRITE_EVERY_MS) return;
  written = now;
  try {
    localStorage.setItem(KEY, String(now));
  } catch {
    // Same as above.
  }
}

/** A long upload or download needs no hands, and must not be cut off for that. */
export async function whileWorking<T>(task: Promise<T>): Promise<T> {
  work++;
  try {
    return await task;
  } finally {
    work--;
  }
}

export const isWorking = (): boolean => work > 0;
