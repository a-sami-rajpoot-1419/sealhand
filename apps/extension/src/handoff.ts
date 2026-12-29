/** Carries a selected text or a link from the right-click menu to our page. */
export type Handoff = { kind: 'text'; text: string } | { kind: 'link'; link: string };

const PARAMETER = 'from';
const key = (id: string): string => `handoff:${id}`;

/** Returns the address of our page that will pick it up. */
export async function leave(handoff: Handoff): Promise<string> {
  const id = crypto.randomUUID();
  // Kept in memory only, and out of reach of web pages.
  await chrome.storage.session.set({ [key(id)]: handoff });
  return `/app.html?${PARAMETER}=${id}`;
}

const isHandoff = (value: unknown): value is Handoff => {
  if (typeof value !== 'object' || value === null) return false;
  const { kind, text, link } = value as Record<string, unknown>;
  return (
    (kind === 'text' && typeof text === 'string') || (kind === 'link' && typeof link === 'string')
  );
};

/** Reads it once and forgets it. `lost` when there should have been one. */
export async function pickUp(): Promise<Handoff | 'lost' | null> {
  const id = new URLSearchParams(window.location.search).get(PARAMETER);
  if (id === null) return null;
  // Reloading the page then starts fresh, instead of looking for something that is gone.
  window.history.replaceState(null, '', window.location.pathname);
  const name = key(id);
  const { [name]: value } = await chrome.storage.session.get(name);
  await chrome.storage.session.remove(name);
  return isHandoff(value) ? value : 'lost';
}

/** Measured with Firefox 162: longer selections arrive without their end, and nothing says so. */
const FIREFOX_SELECTION_LIMIT = 16_384;

/** Whether the end of the text may be missing. Nobody should send half a text by accident. */
export const isCut = (handoff: Handoff | 'lost' | null, browser: 'chromium' | 'firefox'): boolean =>
  browser === 'firefox' &&
  typeof handoff === 'object' &&
  handoff?.kind === 'text' &&
  handoff.text.length >= FIREFOX_SELECTION_LIMIT;
