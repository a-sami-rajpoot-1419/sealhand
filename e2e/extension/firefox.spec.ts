import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { contentOf, expect, sendFile, test as base, textFile } from '../browser/fixtures.ts';
import { built } from './fixtures.ts';
import { type Firefox, startFirefox } from './marionette.ts';

const FIRST_PORT = 2950;

/** Small stand-ins for what Playwright does elsewhere. Each one waits for what it needs. */
const HELPERS = `
  const until = async (look, what) => {
    for (let i = 0; i < 100; i++) {
      const found = look();
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error('Waited for ' + what + ' on: ' + document.body.innerText.slice(0, 600));
  };
  const shown = (selector) => [...document.querySelectorAll(selector)].filter((e) => e.checkVisibility());
  const button = (name) =>
    until(() => shown('button').find((e) => e.textContent.trim() === name && !e.disabled), name);
  const labelled = async (name) => {
    const label = await until(() => shown('label').find((e) => e.textContent.startsWith(name)), name);
    return document.getElementById(label.htmlFor);
  };
  const type = async (name, value) => {
    const field = await labelled(name);
    const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
    // React only notices a value that is set the way the browser does it.
    Object.getOwnPropertyDescriptor(prototype.prototype, 'value').set.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const text = (part) => until(() => document.body.innerText.includes(part), part);
  const tab = async (name) => {
    const found = await until(() => shown('[role=tab]').find((e) => e.textContent === name), name);
    found.focus();
  };
`;

interface Extension {
  firefox: Firefox;
  /** Runs in the extension's page, with the helpers above. */
  act: (script: string, ...values: unknown[]) => Promise<unknown>;
  /** Right-clicks on a page and chooses our entry. Returns its name, or null without one. */
  pick: (selector: string) => Promise<string | null>;
}

const test = base.extend<{ extension: Extension }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires this form
  extension: async ({}, use, testInfo) => {
    const firefox = await startFirefox(testInfo.outputPath(), FIRST_PORT + testInfo.parallelIndex);
    try {
      await firefox.install(built('firefox'));
      await use({
        firefox,
        act: (script, ...values) => firefox.run(HELPERS + script, ...values),
        async pick(selector) {
          await firefox.rightClick(selector);
          return (await firefox.runInBrowser(`
            const menu = document.getElementById('contentAreaContextMenu');
            for (let i = 0; i < 50 && menu.state !== 'open'; i++) await new Promise((r) => setTimeout(r, 100));
            const ours = [...menu.querySelectorAll('menuitem')].find(
              (item) => !item.hidden && /Seal/.test(item.label));
            if (!ours) { menu.hidePopup(); return null; }
            const name = ours.label;
            menu.activateItem(ours);
            return name;`)) as string | null;
        },
      });
    } finally {
      await firefox.close();
    }
  },
});

/** Another website, with something to select and two links. */
async function otherSite(html: string): Promise<{ url: string; close: () => void }> {
  const server = createServer((_request, response) => {
    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.end(html);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/`, close: () => server.close() };
}

const findExtension = `
  const { ExtensionParent } = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs');
  const extension = [...ExtensionParent.GlobalManager.extensionMap.values()].find((e) => e.name === 'Sealhand');
`;
const pressToolbarButton = `${findExtension}
  ExtensionParent.apiManager.global.browserActionFor(extension).triggerAction(window);`;

async function saved(firefox: Firefox, name: string): Promise<Buffer> {
  const path = join(firefox.downloads, name);
  await expect(async () => {
    expect((await readFile(path)).length).toBeGreaterThan(0);
  }).toPass();
  return readFile(path);
}

test('a selected text is carried over whole and sent', async ({ extension, page: website }) => {
  const { firefox, act, pick } = extension;
  const lines = Array.from({ length: 900 }, (_, i) => `line ${i}\tünï ✓`).join('\n');
  const site = await otherSite(`<pre id="text">${lines}</pre><a href="/other">other</a>`);
  await firefox.visit(site.url);
  await firefox.run('getSelection().selectAllChildren(document.querySelector("#text"));');
  expect(await pick('#text')).toBe('Seal this text');
  const url = await firefox.goTo('moz-extension:');
  const given = await act(`return (await labelled('Your text')).value;`);
  expect(given).toBe(lines);
  expect(await act(`return document.body.innerText.includes('on one line');`)).toBe(false);
  expect(new URL(url).pathname).toBe('/app.html');
  const kept = await firefox.run(
    'return [await chrome.storage.session.get(), location.search].map((v) => JSON.stringify(v));',
  );
  expect(kept).toEqual(['{}', '""']);

  const link = await act(`(await button('Seal and get link')).click();
    await text('Sealed and ready');
    return (await labelled('Send this link')).value;`);
  site.close();
  await website.goto(String(link));
  await website.getByRole('button', { name: 'Open it' }).click();
  await expect(website.getByTestId('opened-text')).toHaveText(lines, { useInnerText: true });
});

test('a sealed link is opened from the right-click menu, other links are not', async ({
  extension,
  page: website,
  baseURL,
}) => {
  const { firefox, act, pick } = extension;
  const link = await sendFile(website, textFile('Tax 2026.txt', 'all of it'), 'plum kettle');
  const site = await otherSite(
    `<p><a id="ours" href="${link}">sealed link</a></p><p><a id="other" href="${baseURL}/help#x">another link</a></p>`,
  );
  await firefox.visit(site.url);
  expect(await pick('#other')).toBeNull();
  expect(await pick('#ours')).toBe('Open with Sealhand');
  site.close();
  await firefox.goTo('moz-extension:');
  await act(`await type('Password from the sender', 'wrong guess');
    (await button('Open it')).click();
    await text('That password is not right');
    await type('Password from the sender', 'plum kettle');
    (await button('Open it')).click();
    await text('Opened and saved');`);
  expect((await saved(firefox, 'Tax 2026.txt')).toString()).toBe('all of it');
});

test('the toolbar button opens the page, which sends and locks files', async ({
  extension,
  page: website,
}, testInfo) => {
  const { firefox, act } = extension;
  await firefox.runInBrowser(pressToolbarButton);
  await firefox.goTo('moz-extension:');
  const path = testInfo.outputPath('Plan (1).txt');
  const content = 'plan '.repeat(200_000);
  await writeFile(path, content);

  await firefox.chooseFile('[role=tabpanel][data-state=active] input[type=file]', path);
  const link = await act(`(await labelled('Add a password')).click();
    await type('Password', 'plum kettle river');
    (await button('Seal and get link')).click();
    await text('Sealed and ready');
    return (await labelled('Send this link')).value;`);
  await website.goto(String(link));
  await website.getByLabel('Password from the sender').fill('plum kettle river');
  const [download] = await Promise.all([
    website.waitForEvent('download'),
    website.getByRole('button', { name: 'Open it' }).click(),
  ]);
  expect((await contentOf(download)).toString()).toBe(content);

  const input =
    '[role=tabpanel][data-state=active] [role=tabpanel][data-state=active] input[type=file]';
  await act(`await tab('Lock');`);
  await firefox.chooseFile(input, path);
  await act(`await type('Password', 'plum kettle river');
    (await button('Lock and save')).click();
    await text('Locked and saved');`);
  const locked = await saved(firefox, 'Plan (1).txt.age');
  expect(locked.subarray(0, 21).toString()).toBe('age-encryption.org/v1');
  await act(`await tab('Unlock');`);
  await firefox.chooseFile(input, join(firefox.downloads, 'Plan (1).txt.age'));
  await act(`await type('Password', 'plum kettle river');
    (await button('Unlock and save')).click();
    await text('Unlocked and saved');`);
  expect((await saved(firefox, 'Plan (1).txt')).toString()).toBe(content);
});

test('a selection that Firefox cuts short is not sent by accident', async ({ extension }) => {
  const { firefox, act, pick } = extension;
  const site = await otherSite(`<pre id="text">${'long line\n'.repeat(3000)}</pre>`);
  await firefox.visit(site.url);
  await firefox.run('getSelection().selectAllChildren(document.querySelector("#text"));');
  expect(await pick('#text')).toBe('Seal this text');
  site.close();
  await firefox.goTo('moz-extension:');
  await act(`await text('only the first part of a selection');`);
  expect(await act(`return (await labelled('Your text')).value;`)).toBe('');
});

test('without access to our site it says so, and works once allowed', async ({ extension }) => {
  const { firefox, act } = extension;
  await firefox.runInBrowser(pressToolbarButton);
  await firefox.goTo('moz-extension:');
  const access = `{ origins: ['http://localhost/*'] }`;
  await firefox.runInBrowser(`${findExtension}
    const { ExtensionPermissions } = ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs');
    await ExtensionPermissions.remove(extension.id, { permissions: [], ...${access} }, extension);`);
  await act(`await button('Allow it');`);
  await firefox.runInBrowser(`${findExtension}
    const { ExtensionPermissions } = ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs');
    await ExtensionPermissions.add(extension.id, { permissions: [], ...${access} }, extension);`);
  await act(
    `await until(() => !document.body.innerText.includes('Allow it'), 'the notice to go');`,
  );
});
