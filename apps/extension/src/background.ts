/** Only opens our page. It never reads or changes the pages people visit. */
import { type Handoff, leave } from './handoff.ts';
import { SITE_PATTERN } from './site.ts';

const TEXT = 'seal-text';
const LINK = 'open-link';

function report(error: unknown): void {
  // eslint-disable-next-line no-console -- there is no page to show it on
  console.error(error);
}

async function openPage(handoff?: Handoff): Promise<void> {
  const url = handoff ? await leave(handoff) : '/app.html';
  await chrome.tabs.create({ url: chrome.runtime.getURL(url) });
}

chrome.runtime.onInstalled.addListener(() => {
  // An update may come with other entries.
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: TEXT, title: 'Seal this text', contexts: ['selection'] });
    chrome.contextMenus.create({
      id: LINK,
      title: 'Open with Sealhand',
      contexts: ['link'],
      targetUrlPatterns: [`${SITE_PATTERN}/s/*`],
    });
  });
});

chrome.action.onClicked.addListener(() => {
  openPage().catch(report);
});

chrome.contextMenus.onClicked.addListener(({ menuItemId, selectionText, linkUrl }) => {
  if (menuItemId === TEXT && selectionText) {
    openPage({ kind: 'text', text: selectionText }).catch(report);
  } else if (menuItemId === LINK && linkUrl) {
    openPage({ kind: 'link', link: linkUrl }).catch(report);
  }
});
