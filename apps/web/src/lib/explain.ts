import { AppError } from '@sealhand/shared';
import { WorkerError } from './crypto-client';

const OFFLINE = 'You are offline. Reconnect and try again.';

const WORKER_MESSAGES: Record<string, string> = {
  unreadable: 'We could not read that file. It may have been moved or changed. Choose it again.',
  wrong_key: 'That did not unlock it. Check the password and try again.',
  corrupt:
    'This file is damaged or was changed, so we did not keep it. Ask for it to be sent again.',
  // Measured in WebKit: a frozen page often stays frozen after a reload, but a new tab works.
  stalled:
    'Your browser stopped responding part way. Try again, and if it stops again, use a new tab.',
  worker: 'Part of this page could not be loaded. Check your connection and try again.',
  cancelled: 'The download was cancelled in your browser. Try again when you are ready.',
  download_lost:
    'Your browser stopped the download part way, so delete the unfinished file and try again.',
  locked_with_key:
    'This file is locked with a key, not a password. Open it with the age tool and that key.',
  locked_with_not_age:
    'This is not a file locked by Sealhand or age. Choose a file ending in .age.',
};

export function waitText(seconds: number): string {
  if (seconds < 60) return 'a minute';
  const minutes = Math.ceil(seconds / 60);
  return minutes < 60 ? `${minutes} minutes` : `${Math.ceil(minutes / 60)} hours`;
}

/** Turns any failure into something the person can act on. */
export function explain(error: unknown): string {
  if (error instanceof AppError) {
    if (error.code === 'rate_limited' && error.retryAfterSeconds) {
      return `Too many attempts. Please wait ${waitText(error.retryAfterSeconds)} and try again.`;
    }
    if (error.code === 'locked' && error.retryAfterSeconds) {
      return `Too many wrong passwords. Try again in ${waitText(error.retryAfterSeconds)}.`;
    }
    if (error.code === 'unavailable' && !navigator.onLine) {
      return OFFLINE;
    }
    return error.message;
  }
  // Some code is only fetched when it is needed, and that fails in many ways without a connection.
  const known = error instanceof WorkerError ? WORKER_MESSAGES[error.code] : undefined;
  const notLoaded = !known || known === WORKER_MESSAGES.worker;
  if (notLoaded && !navigator.onLine) return OFFLINE;
  if (known) return known;
  // eslint-disable-next-line no-console -- unexpected, so keep the details for a bug report
  console.error(error);
  return 'Something went wrong in your browser. Reload the page, or try a different browser.';
}
