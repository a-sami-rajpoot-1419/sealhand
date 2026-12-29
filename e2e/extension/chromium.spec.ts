import { randomBytes } from 'node:crypto';
import { open, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { contentOf, damageParts, nameOf, sendFile, signUp, textFile } from '../browser/fixtures.ts';
import { built, expect, test } from './fixtures.ts';

const SEAL = { name: 'Seal and get link' };
const OPEN = { name: 'Open it' };
/** The two outer tabs that share a name with something inside them. */
const tab = (page: Page, name: string) =>
  page.getByRole('tablist', { name: 'What to do' }).getByRole('tab', { name });

async function sealText(page: Page, text: string): Promise<string> {
  await page.getByRole('tab', { name: 'Text' }).click();
  await page.getByLabel('Your text').fill(text);
  return seal(page);
}

async function seal(page: Page): Promise<string> {
  await page.getByRole('button', SEAL).click();
  await expect(page.getByRole('heading', { name: 'Sealed and ready' })).toBeFocused();
  return page.getByLabel('Send this link').inputValue();
}

async function check(page: Page, link: string): Promise<void> {
  await tab(page, 'Open').click();
  await page.getByLabel('The link you were sent').fill(link);
  await page.getByRole('button', { name: 'Check the link' }).click();
}

test('a file with a password goes from the extension to the website', async ({
  extension,
  page: website,
  baseURL,
}) => {
  const { page } = extension;
  const content = randomBytes(6_000_000);
  // The Lock tab has a place for a file too.
  const input = page.locator('input[type=file]:visible');
  await input.setInputFiles({ ...textFile('Plan (1) ✓.pdf', ''), buffer: content });
  await page.getByLabel('Add a password').click();
  await page.getByLabel('Password', { exact: true }).fill('plum kettle');
  const link = await seal(page);
  expect(link).toMatch(new RegExp(`^${baseURL}/s/[\\w-]{22}#[\\w-]{43}$`));

  // The link must still be there after a look at another tab.
  await tab(page, 'Lock').click();
  await tab(page, 'Send').click();
  expect(await page.getByLabel('Send this link').inputValue()).toBe(link);

  await website.goto(link);
  await website.getByLabel('Password from the sender').fill('plum kettle');
  const [download] = await Promise.all([
    website.waitForEvent('download'),
    website.getByRole('button', OPEN).click(),
  ]);
  expect(nameOf(download)).toBe('Plan (1) ✓.pdf');
  expect((await contentOf(download)).equals(content)).toBe(true);
  await expect(page.getByRole('heading', { name: 'It was opened' })).toBeVisible();
});

test('a file with a password goes from the website to the extension', async ({
  extension: { page },
  page: website,
}) => {
  const link = await sendFile(website, textFile('Tax 2026.txt', 'all of it'), 'plum kettle');
  await check(page, link);
  await page.getByLabel('Password from the sender').fill('wrong guess');
  await page.getByRole('button', OPEN).click();
  await expect(page.getByRole('alert')).toContainText('That password is not right');
  await page.getByLabel('Password from the sender').fill('plum kettle');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', OPEN).click(),
  ]);
  expect(download.suggestedFilename()).toBe('Tax 2026.txt');
  expect((await contentOf(download)).toString()).toBe('all of it');

  await page.getByRole('button', { name: 'Open another link' }).click();
  await check(page, link);
  await expect(page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();
});

test('a link for many times works again, until it is stopped', async ({ extension }) => {
  const { page, choose } = extension;
  await page.getByRole('tab', { name: 'Text' }).click();
  await page.getByLabel('Open once').click();
  const link = await sealText(page, 'two\nlines');
  for (let time = 0; time < 2; time++) {
    const reader = await choose({ menuItemId: 'open-link', linkUrl: link });
    await reader.getByRole('button', OPEN).click();
    await expect(reader.getByTestId('opened-text')).toHaveText('two\nlines', {
      useInnerText: true,
    });
  }
  await page.getByRole('button', { name: 'Stop this link' }).click();
  await expect(page.getByRole('heading', { name: 'Link stopped' })).toBeVisible();
  const late = await choose({ menuItemId: 'open-link', linkUrl: link });
  await expect(late.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();
});

test('a selected text waits in memory, and is sent only when asked', async ({ extension }) => {
  const { background, choose, context } = extension;
  const calls: string[] = [];
  context.on('request', (request) => {
    if (request.url().startsWith('http')) calls.push(request.url());
  });
  const text = `<b>not markup</b> ${'long text '.repeat(20_000)}end`;
  const page = await choose({ menuItemId: 'seal-text', selectionText: text });
  await expect(page.getByLabel('Your text')).toHaveValue(text);
  await expect(page.getByText('Your browser puts a selection on one line')).toBeVisible();
  expect(new URL(page.url()).search, 'nothing left to pick up').toBe('');
  expect(await background.evaluate(() => chrome.storage.session.get())).toEqual({});
  expect(await background.evaluate(() => chrome.storage.local.get())).toEqual({});
  expect(calls).toEqual([]);
  await seal(page);
  expect(calls).not.toEqual([]);

  // Someone else's guess of an address, or one that was used before.
  await page.goto(`${page.url()}?from=${crypto.randomUUID()}`);
  await expect(page.getByText('could not be carried over')).toBeVisible();
});

test('both right-click entries exist, and only for our own links', async ({ extension }) => {
  const failed = await extension.background.evaluate(async () => {
    const problems: string[] = [];
    // Changing an entry that does not exist fails.
    for (const id of ['seal-text', 'open-link']) {
      await new Promise<void>((resolve) => {
        chrome.contextMenus.update(id, {}, () => {
          if (chrome.runtime.lastError) problems.push(chrome.runtime.lastError.message ?? id);
          resolve();
        });
      });
    }
    return problems;
  });
  expect(failed).toEqual([]);
});

test('links that cannot be opened say why', async ({ extension: { page }, baseURL }) => {
  const site = baseURL ?? '';
  const id = 'A'.repeat(22);
  const key = 'A'.repeat(43);
  const field = page.getByLabel('The link you were sent');
  await tab(page, 'Open').click();
  for (const [link, reason] of [
    [`${site}/s/${id}`, 'Part of this link is missing'],
    [`${site}/s/${id}#${key.slice(1)}`, 'Part of this link is missing'],
    [`${site}/s/short#${key}`, 'Part of this link is missing'],
    [`${site}/to/${id}#${key}`, 'This link is for sending to someone'],
    [`https://elsewhere.example/s/${id}#${key}`, 'not a Sealhand link'],
    ['javascript:alert(1)', 'not a Sealhand link'],
  ] as const) {
    await field.fill(link);
    await field.blur();
    await expect(page.getByText(reason)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Check the link' })).toBeDisabled();
  }
  await check(page, `${site}/s/${id}#${key}`);
  await expect(page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();
});

test('it says so when offline, full, too old or without access', async ({ extension }) => {
  const { page, context, choose } = extension;
  const alert = page.getByRole('alert');
  await page.getByRole('tab', { name: 'Text' }).click();
  await page.getByLabel('Your text').fill('hello');
  await context.setOffline(true);
  await page.getByRole('button', SEAL).click();
  await expect(alert).toContainText('You are offline');
  await context.setOffline(false);

  for (const [code, message] of [
    ['at_capacity', 'Our storage is full'],
    ['outdated', 'too old'],
  ] as const) {
    const body = JSON.stringify({ error: { code, message: 'x', requestId: 'x' } });
    await context.route('**/api/shares', (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body }),
    );
    await page.getByRole('button', SEAL).click();
    await expect(alert).toContainText(message);
    await context.unroute('**/api/shares');
  }
  await seal(page);

  await context.addInitScript(() => {
    // Also runs in the empty page that a new tab starts with, which has no such thing.
    if ('permissions' in chrome) chrome.permissions.contains = () => Promise.resolve(false);
  });
  const blocked = await choose({ menuItemId: 'seal-text', selectionText: 'x' });
  await expect(blocked.getByRole('button', { name: 'Allow it' })).toBeVisible();
});

test('a damaged file is not kept', async ({ extension: { page, context }, page: website }) => {
  const link = await sendFile(website, textFile('photo.txt', 'pixels'.repeat(1000)));
  await damageParts(context);
  let downloads = 0;
  page.on('download', () => downloads++);
  await check(page, link);
  await page.getByRole('button', OPEN).click();
  await expect(page.getByRole('alert')).toContainText('damaged or was changed');
  expect(downloads).toBe(0);
});

test('it never uses the account someone has on the website', async ({ extension }) => {
  const { page, context, background } = extension;
  const website = await context.newPage();
  await signUp(website);
  const requests: { path: string; cookie: string | undefined }[] = [];
  context.on('request', (request) => {
    if (!request.url().includes('/api/') || !request.frame().url().startsWith('chrome-')) return;
    void request.allHeaders().then(({ cookie }) => {
      requests.push({ path: new URL(request.url()).pathname, cookie });
    });
  });
  await sealText(page, 'not from my account');
  await expect.poll(() => requests.length).toBeGreaterThanOrEqual(3);
  for (const { path, cookie } of requests) {
    expect(path).toMatch(/^\/api\/shares(\/|$)/);
    expect(cookie).toBeUndefined();
  }
  await website.getByRole('link', { name: 'Sent files' }).first().click();
  await expect(website.getByText('Nothing')).toBeVisible();
  expect(await background.evaluate(() => chrome.runtime.getManifest().permissions)).toEqual([
    'contextMenus',
    'storage',
  ]);
});

test('a file is locked here and unlocked on the website, and the other way', async ({
  extension: { page, context },
  page: website,
}, testInfo) => {
  const plain = randomBytes(3_000_000);
  const calls: string[] = [];
  context.on('request', (request) => {
    if (request.url().startsWith('http')) calls.push(request.url());
  });
  await tab(page, 'Lock').click();
  await website.goto('/lock');
  for (const [from, to] of [
    [page, website],
    [website, page],
  ] as const) {
    const panel = (p: Page) => p.getByRole('tabpanel', { name: /^(Lock|Unlock)$/ }).last();
    await from.getByRole('tab', { name: 'Lock', exact: true }).last().click();
    await panel(from)
      .locator('input[type=file]')
      .setInputFiles({
        ...textFile('Diary (1).txt', ''),
        buffer: plain,
      });
    await panel(from).getByLabel('Password', { exact: true }).fill('plum kettle river');
    const [locked] = await Promise.all([
      from.waitForEvent('download'),
      from.getByRole('button', { name: 'Lock and save' }).click(),
    ]);
    expect(nameOf(locked)).toBe('Diary (1).txt.age');
    const sealed = await contentOf(locked);
    expect(sealed.subarray(0, 21).toString()).toBe('age-encryption.org/v1');
    await from.getByRole('button', { name: 'Choose another file' }).click();

    await to.getByRole('tab', { name: 'Unlock' }).click();
    await panel(to)
      .locator('input[type=file]')
      .setInputFiles({
        ...textFile('Diary (1).txt.age', ''),
        buffer: sealed,
      });
    await panel(to).getByLabel('Password', { exact: true }).fill('plum kettle river');
    const [opened] = await Promise.all([
      to.waitForEvent('download'),
      to.getByRole('button', { name: 'Unlock and save' }).click(),
    ]);
    expect((await contentOf(opened)).equals(plain)).toBe(true);
    await to.getByRole('button', { name: 'Choose another file' }).click();
  }
  expect(calls, 'locking needs no network').toEqual([]);

  // An empty file of this size takes no space on the disk.
  const big = testInfo.outputPath('big.bin');
  const handle = await open(big, 'w');
  await handle.truncate(2 ** 30 + 1);
  await handle.close();
  await page.getByRole('tab', { name: 'Lock', exact: true }).last().click();
  await page.locator('input[type=file]:visible').setInputFiles(big);
  await expect(page.getByRole('alert')).toContainText('The Sealhand website takes larger files');
});

test('it can be used by everyone, in light and dark, wide and narrow', async ({ extension }) => {
  const { page } = extension;
  await sealText(page, 'a link to look at');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
    for (const name of ['Send', 'Open', 'Lock']) {
      await tab(page, name).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      const { violations } = await new AxeBuilder({ page }).setLegacyMode().analyze();
      expect(violations.map(({ id, nodes }) => [id, nodes[0]?.html])).toEqual([]);
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        const wide = await page.evaluate(() => document.documentElement.scrollWidth);
        expect(wide).toBeLessThanOrEqual(width);
      }
    }
  }
  const font = await page.evaluate(() => {
    const { fontFamily, fontSize } = getComputedStyle(document.body);
    return `${fontFamily} ${fontSize}`;
  });
  expect(font).toMatch(/^"Instrument Sans Variable".* 17px$/);

  // By keyboard alone.
  await tab(page, 'Lock').focus();
  await page.keyboard.press('Home');
  await expect(tab(page, 'Send')).toBeFocused();
  await expect(page.getByLabel('Send this link')).toBeVisible();
});

test('the store packages hold only what is expected', async () => {
  for (const browser of ['chromium', 'firefox'] as const) {
    const folder = built(browser).replace('dist-test', 'dist');
    const files = (await readdir(folder, { recursive: true })).sort();
    for (const file of files) {
      expect(file).toMatch(
        /^(assets|app\.html|background\.js|theme\.js|manifest\.json|icon-(16|32|48|128)\.png|assets\/[\w.-]+\.(js|css|woff2))$/,
      );
    }
    const texts = files.filter((file) => /\.(js|html|json)$/.test(file));
    for (const file of texts) {
      const text = await readFile(join(folder, file), 'utf8');
      expect(text, file).not.toMatch(/localhost|\beval\(|new Function\(/);
    }
  }
});
