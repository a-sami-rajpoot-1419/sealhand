import { CAN_STREAM_TO_DISK } from '@/lib/platform';

/** Saves a finished file. Always as plain bytes, so a browser never opens it as a page of ours. */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(new Blob([blob], { type: 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Some browsers read the address only after the click has returned.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

export interface StreamedDownload {
  /** Give this to the crypto worker. */
  port: MessagePort;
  begin: () => void;
  /** Call when every piece has been handed over. */
  finish: () => void;
  cancel: () => void;
}

const WORKER_WAIT_MS = 5000;
/** For the browser to open the download. Longer than the helper waits for our answer. */
const REQUEST_WAIT_MS = 30_000;
const CHECK_EVERY_MS = 2000;
/** A busy device can answer late. A worker that was stopped restarts and says so by itself. */
const MAX_UNANSWERED = 5;

function within<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Timed out'));
    }, ms);
    work.then(resolve, reject).finally(() => {
      clearTimeout(timer);
    });
  });
}

/**
 * Browsers stop a service worker that looks idle, and Firefox does not count a running download.
 * The file would then be cut short and still look complete. Asking after it keeps it awake, and
 * tells us if it was stopped anyway.
 */
export function watchOver(worker: ServiceWorker, id: string, onLost: () => void): () => void {
  let unanswered = 0;
  const timer = setInterval(() => {
    if (unanswered >= MAX_UNANSWERED) {
      lost();
      return;
    }
    unanswered++;
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = ({ data: running }: MessageEvent<boolean>) => {
      port1.close();
      if (running) unanswered = 0;
      else lost();
    };
    worker.postMessage({ check: id }, [port2]);
  }, CHECK_EVERY_MS);
  const stop = (): void => {
    clearInterval(timer);
    onLost = () => undefined;
  };
  const lost = (): void => {
    const report = onLost;
    stop();
    report();
  };
  return stop;
}

/**
 * Prepares a download that is written to disk while it is being made. Returns null where the
 * browser does not allow it, such as some private windows. The file is then built in memory.
 * `onLost` runs if the browser stops the download part way.
 */
export async function streamedDownload(
  name: string,
  onLost: () => void,
): Promise<StreamedDownload | null> {
  if (!CAN_STREAM_TO_DISK || !('serviceWorker' in navigator)) return null;
  try {
    await navigator.serviceWorker.register('/download-worker.js');
    const { active } = await within(navigator.serviceWorker.ready, WORKER_WAIT_MS);
    if (!active) return null;
    const id = crypto.randomUUID();
    const pieces = new MessageChannel();
    const reply = new MessageChannel();
    const ready = new Promise<void>((resolve) => {
      reply.port1.onmessage = () => {
        resolve();
      };
    });
    active.postMessage({ check: id }, [reply.port2]);
    await within(ready, WORKER_WAIT_MS);
    let frame: HTMLIFrameElement | undefined;
    let stopWatching = (): void => undefined;
    // The helper asks when the download is opened. Told any earlier, it could be restarted by the
    // browser in between and forget.
    const handOver = ({ data, source }: MessageEvent<{ wanted?: string }>): void => {
      if (data.wanted !== id || !(source instanceof ServiceWorker)) return;
      stopWatching();
      source.postMessage({ give: id, name }, [pieces.port2]);
      stopWatching = watchOver(source, id, onLost);
    };
    return {
      port: pieces.port1,
      begin() {
        frame = document.createElement('iframe');
        frame.hidden = true;
        frame.src = `/download/${id}`;
        const timer = setTimeout(onLost, REQUEST_WAIT_MS);
        stopWatching = () => {
          clearTimeout(timer);
          navigator.serviceWorker.removeEventListener('message', handOver);
        };
        navigator.serviceWorker.addEventListener('message', handOver);
        document.body.append(frame);
      },
      finish() {
        stopWatching();
      },
      cancel() {
        stopWatching();
        active.postMessage({ cancel: id });
        frame?.remove();
      },
    };
  } catch (error) {
    // eslint-disable-next-line no-console -- not a failure for the user, but worth knowing
    console.warn('Streaming to disk is not available, using memory instead', error);
    return null;
  }
}
