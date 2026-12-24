import type { ComponentType } from 'react';

/** The page's code did not arrive, as opposed to a mistake inside the page. */
export class PageLoadError extends Error {
  override readonly name = 'PageLoadError';
}

/** Some networks drop a connection now and then. Together these wait about two seconds. */
const PAUSES_MS = [200, 600, 1200];

export async function withRetries<T>(work: () => Promise<T>): Promise<T> {
  for (const pause of PAUSES_MS) {
    try {
      return await work();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
  return work();
}

const loaders: (() => Promise<unknown>)[] = [];

/** For a route's `lazy`: one page out of a file that is loaded when it is first needed. */
export function lazyPage<K extends string>(
  load: () => Promise<Record<K, ComponentType>>,
  name: K,
): () => Promise<{ Component: ComponentType }> {
  loaders.push(load);
  return async () => {
    try {
      return { Component: (await withRetries(load))[name] };
    } catch (cause) {
      throw new PageLoadError('The code of this page did not load', { cause });
    }
  };
}

interface Connection {
  saveData?: boolean;
}

/** Fetches the other pages while nothing else is going on, so that opening one needs no network. */
export async function loadOtherPages(): Promise<void> {
  const { connection } = navigator as { connection?: Connection };
  if (connection?.saveData) return;
  for (const load of loaders) {
    // One that fails here is loaded again when somebody opens it, and that attempt is the one to report.
    await load().catch(() => undefined);
  }
}

const RELOADED = 'reloaded-at';
const ONCE_PER_MS = 60_000;

/** Whether to load the site again without asking. At most once a minute, so it can never go in circles. */
export function mayReload(error: unknown, now = Date.now()): boolean {
  if (!(error instanceof PageLoadError)) return false;
  try {
    if (now - Number(sessionStorage.getItem(RELOADED) ?? 0) < ONCE_PER_MS) return false;
    sessionStorage.setItem(RELOADED, String(now));
    return true;
  } catch {
    // Without storage there is no telling whether this already happened.
    return false;
  }
}
