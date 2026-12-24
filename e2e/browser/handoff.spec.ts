import { execFile } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  createLink,
  encryptFile,
  formatLink,
  generateKeyPair,
  PAYMENT_TYPE,
  randomBytes,
  signingKeyFrom,
  signPayment,
  toBase64Url,
} from '@sealhand/crypto';
import type { Page } from '@playwright/test';
import {
  accountTab,
  chooseFile,
  contentOf,
  expect,
  nameOf,
  signUp,
  test,
  testWithRoutes,
  textFile,
} from './fixtures.ts';

const IBAN = 'DE89 3704 0044 0532 0130 00';
const OTHER_IBAN = 'GB82 WEST 1234 5698 7654 32';

const words = (page: Page): Promise<string[]> => page.getByRole('listitem').allInnerTexts();
const sixWords = async (page: Page, heading: string): Promise<string[]> => {
  const box = page.locator('div', { has: page.getByRole('heading', { name: heading }) }).last();
  await expect(box.getByRole('listitem')).toHaveCount(6);
  return box.getByRole('listitem').allInnerTexts();
};

async function sendDetails(page: Page, iban: string): Promise<{ link: string; words: string[] }> {
  await accountTab(page, 'Overview').click();
  await page.getByRole('link', { name: 'Send payment details' }).click();
  await page.getByLabel('Name on the account').fill('Harbour Joinery Ltd');
  await page.getByLabel('IBAN', { exact: true }).fill(iban);
  await page.getByLabel('Amount (optional)').fill('1,250.00 EUR');
  await page.getByRole('button', { name: 'Seal and get link' }).click();
  await expect(page.getByRole('heading', { name: 'Sealed and ready' })).toBeFocused();
  return {
    link: await page.getByLabel('Send this link').inputValue(),
    words: await sixWords(page, 'Read these six words when they call you'),
  };
}

async function openDetails(page: Page, link: string): Promise<void> {
  // Following a link inside the page keeps the account unlocked, as a click in the site would.
  await page.goto(link);
  await page.getByRole('button', { name: /^Open/ }).click();
}

test('payment details are confirmed by phone, and a later change raises a warning', async ({
  page,
  other,
}) => {
  test.slow();
  await signUp(page);
  await signUp(other);
  const first = await sendDetails(page, IBAN);

  await openDetails(other, first.link);
  await other.getByLabel('Password', { exact: true }).fill('copper lantern orbit');
  await other.getByRole('button', { name: 'Unlock' }).click();
  await expect(other.getByRole('heading', { name: 'Call before you pay' })).toBeVisible();
  expect(await sixWords(other, 'You should hear exactly this')).toEqual(first.words);
  // The number stays hidden until the words are confirmed.
  await expect(other.getByLabel('IBAN')).toHaveCount(0);
  await other.getByRole('button', { name: 'All six words match' }).click();
  await expect(other.getByLabel('IBAN', { exact: true })).toHaveValue(IBAN.replaceAll(' ', ''));
  await expect(other.getByLabel('Amount', { exact: true })).toHaveValue('1,250.00 EUR');

  const unlock = async (): Promise<void> => {
    await other.getByLabel('Password', { exact: true }).fill('copper lantern orbit');
    await other.getByRole('button', { name: 'Unlock' }).click();
  };
  await openDetails(other, (await sendDetails(page, IBAN)).link);
  await unlock();
  await expect(other.getByText(/Same key and same account as you confirmed/)).toBeVisible();

  const changed = await sendDetails(page, OTHER_IBAN);
  expect(changed.words).not.toEqual(first.words);
  await openDetails(other, changed.link);
  await unlock();
  await expect(other.getByRole('alert')).toContainText('The account is different');
  await other.getByRole('button', { name: 'They do not match' }).click();
  await expect(other.getByRole('heading', { name: 'Do not pay' })).toBeFocused();
  await expect(other.getByLabel('IBAN')).toHaveCount(0);

  // The sender can read the words again later.
  await accountTab(page, 'Sent files').click();
  await page
    .getByRole('button', { name: /^Six words for/ })
    .last()
    .click();
  expect(await words(page).then((all) => all.join())).toContain(first.words[0]);
});

test('payment details with a mistyped number are not sent', async ({ page }) => {
  await signUp(page);
  await page.getByRole('link', { name: 'Send payment details' }).click();
  await page.getByLabel('Name on the account').fill('Harbour Joinery Ltd');
  await page.getByLabel('IBAN', { exact: true }).fill(IBAN.replace('89', '98'));
  await page.getByLabel('Name on the account').focus();
  await expect(page.getByText('That IBAN has a typo or is incomplete.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Seal and get link' })).toBeDisabled();
  await expect(page.getByLabel('IBAN', { exact: true })).toHaveAttribute('aria-invalid', 'true');
});

test('payment details copied from another link are refused', async ({ page, request }) => {
  const link = await createLink();
  const signer = signingKeyFrom(randomBytes(32));
  // Correctly signed, but for a different link.
  const { file } = signPayment(signer, toBase64Url(randomBytes(16)), {
    payee: 'Harbour Joinery Ltd',
    account: { kind: 'iban', iban: IBAN.replaceAll(' ', '') },
    amount: '',
    reference: '',
  });
  const info = { name: 'payment details', type: PAYMENT_TYPE };
  const sealed = await encryptFile(new Blob([file]).stream(), info, link.keys.recipient);
  const body = await new Response(sealed.stream as ReadableStream<Uint8Array<ArrayBuffer>>).bytes();
  const manageToken = toBase64Url(randomBytes(32));
  await page.goto('/');
  const { origin } = new URL(page.url());
  const headers = { origin, authorization: `Bearer ${manageToken}` };
  const url = `${origin}/api/shares`;
  const share = {
    id: link.shareId,
    manageToken,
    ...link.tokens,
    sealedIdentity: toBase64Url(link.sealedIdentity),
    size: body.length,
    ageSeconds: 3600,
  };
  expect((await request.post(url, { headers: { origin }, data: share })).status()).toBe(201);
  const part = `${url}/${link.shareId}/parts/0`;
  expect((await request.put(part, { headers, data: Buffer.from(body) })).status()).toBe(204);
  const done = { sealedMetadata: toBase64Url(await sealed.metadata) };
  await request.post(`${url}/${link.shareId}/complete`, { headers, data: done });

  await openDetails(page, formatLink(origin, link.shareId, link.secret));
  await expect(
    page.getByRole('heading', { name: 'Do not use these payment details' }),
  ).toBeFocused();
  await expect(page.getByText(/DE89/)).toHaveCount(0);
});

async function makeInbox(page: Page): Promise<string> {
  await accountTab(page, 'Inbox').click();
  await page.getByRole('button', { name: 'Make my inbox link' }).click();
  return page.getByLabel('Your inbox link').inputValue();
}

test('a stranger sends to an inbox and only the owner opens it', async ({ page, other }) => {
  test.slow();
  await signUp(page);
  const link = await makeInbox(page);
  await other.goto(link);
  await chooseFile(other, textFile('lease.txt', 'signed lease'));
  await other.getByLabel('Your name (optional)').fill('Ana');
  await other.getByLabel('Note (optional)').fill('<b>Page 3</b> needs a signature');
  await other.getByRole('button', { name: 'Seal and send' }).click();
  await expect(other.getByRole('heading', { name: 'Delivered' })).toBeFocused();

  await page.getByRole('button', { name: 'Check for new files' }).click();
  await expect(page.getByRole('heading', { name: 'lease.txt' })).toBeVisible();
  await expect(page.getByText('<b>Page 3</b> needs a signature')).toBeVisible();
  const saving = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Open and save lease.txt' }).click();
  expect((await contentOf(await saving)).toString()).toBe('signed lease');

  await other.getByRole('button', { name: 'Take it back' }).click();
  await expect(other.getByRole('heading', { name: 'Taken back' })).toBeFocused();
  await page.getByRole('button', { name: 'Check for new files' }).click();
  // What was opened stays in the history until it is removed there.
  await expect(page.getByText('Taken back by the sender')).toBeVisible();
  await expect(page.getByText(/^Opened [A-Z].*\d/)).toBeVisible();
  await page.getByRole('button', { name: 'Remove lease.txt from the history' }).click();
  await expect(page.getByText('Nothing here yet')).toBeVisible();

  await page.getByRole('button', { name: 'New link' }).click();
  await page.getByRole('button', { name: 'Replace the link' }).click();
  await expect(page.getByLabel('Your inbox link')).not.toHaveValue(link);
  await other.reload();
  await expect(other.getByRole('heading', { name: /not here any more/ })).toBeVisible();
});

test('a text sent to an inbox is shown to its owner', async ({ page, other }) => {
  await signUp(page);
  await accountTab(page, 'Inbox').click();
  await page.getByRole('button', { name: 'Make my inbox link' }).click();
  await other.goto(await page.getByLabel('Your inbox link').inputValue());
  await other.getByRole('tab', { name: 'Text' }).click();
  await other.getByLabel('Your text').fill('The gate code is 4711.');
  await other.getByRole('button', { name: 'Seal and send' }).click();
  await expect(other.getByRole('heading', { name: 'Delivered' })).toBeVisible();
  await page.getByRole('button', { name: 'Check for new files' }).click();
  await page.getByRole('button', { name: 'Open Message.txt' }).click();
  await expect(page.getByTestId('opened-text')).toHaveText('The gate code is 4711.');
  await expect(other.getByText('They have opened it')).toBeVisible();
});

testWithRoutes(
  'a swapped inbox key is noticed before anything is sent',
  async ({ page, other }) => {
    await signUp(page);
    const link = await makeInbox(page);
    const { recipient } = await generateKeyPair();
    await other.route('**/api/inboxes/*', (route) => route.fulfill({ json: { recipient } }));
    await other.goto(link);
    await expect(other.getByRole('heading', { name: 'Do not send anything here' })).toBeVisible();
    await expect(other.locator('input[type=file]')).toHaveCount(0);
  },
);

test('a receipt reaches the sender, and a changed copy is caught', async ({ page, other }) => {
  test.slow();
  await signUp(page);
  await accountTab(page, 'Send').click();
  await chooseFile(page, textFile('plan.txt', 'the plan'));
  await page.getByRole('button', { name: 'Seal and get link' }).click();
  await other.goto(await page.getByLabel('Send this link').inputValue());
  await expect(other.getByText(/The sender gets a signed receipt/)).toBeVisible();
  await other.getByRole('button', { name: 'Open it' }).click();
  await expect(other.getByText(/The sender now has a signed receipt/)).toBeVisible();

  // Publishes the log now, so that the answers do not depend on when that last happened. A saved
  // receipt holds what was published by then.
  expect((await page.request.get('/cdn-cgi/local/scheduled')).ok()).toBe(true);
  await accountTab(page, 'Sent files').click();
  await page.getByRole('button', { name: 'Receipts for plan.txt' }).click();
  await expect(page.getByText('The signature and the log entry check out.')).toBeVisible();
  const saving = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save receipt' }).click();
  const proof = (await contentOf(await saving)).toString();

  const check = async (text: string): Promise<void> => {
    await other.goto('/receipts');
    await chooseFile(other, textFile('plan.txt.receipt.json', text));
  };
  await check(proof);
  await expect(other.getByRole('heading', { name: 'This receipt is genuine' })).toBeVisible();
  const { digest } = JSON.parse(proof) as { digest: string };
  await check(proof.replace(digest, toBase64Url(randomBytes(32))));
  await expect(other.getByRole('heading', { name: /changed or forged/ })).toBeVisible();
  await check('{"hello": 1}');
  await expect(other.getByRole('heading', { name: 'This is not a receipt file' })).toBeVisible();
});

testWithRoutes(
  'the public log can be recomputed, and a rewritten one is caught',
  async ({ page, other }) => {
    test.slow();
    // The log needs an entry and a checkpoint, which a new database does not have.
    await signUp(page);
    await accountTab(page, 'Send').click();
    await chooseFile(page, textFile('log.txt', 'an entry'));
    await page.getByRole('button', { name: 'Seal and get link' }).click();
    await other.goto(await page.getByLabel('Send this link').inputValue());
    await other.getByRole('button', { name: 'Open it' }).click();
    await expect(other.getByText(/The sender now has a signed receipt/)).toBeVisible();
    expect((await page.request.get('/cdn-cgi/local/scheduled')).ok()).toBe(true);

    await page.goto('/receipts');
    await page.getByRole('button', { name: 'Recheck the whole log' }).click();
    await expect(page.getByText(/^All \d+ entries fit/)).toBeVisible();
    await page.route('**/api/receipts/log?after=0', async (route) => {
      const response = await route.fetch();
      const { entries } = (await response.json()) as { entries: string[] };
      entries[0] = toBase64Url(randomBytes(32));
      await route.fulfill({ json: { entries } });
    });
    await page.getByRole('button', { name: 'Recheck the whole log' }).click();
    await expect(page.getByText(/The log does not fit checkpoint/)).toBeVisible();
  },
);

test('the official age tool opens the saved copy', async ({ page, other }) => {
  const age = process.env.AGE_BIN;
  test.skip(!age, 'needs AGE_BIN');
  await page.goto('/');
  await chooseFile(page, textFile('my report.txt', 'opened without Sealhand'));
  await page.getByRole('button', { name: 'Seal and get link' }).click();
  await other.goto(await page.getByLabel('Send this link').inputValue());
  await other.getByRole('button', { name: 'Open it' }).click();
  await other.getByText('Keep a locked copy that works without us').click();
  const folder = await mkdtemp(join(tmpdir(), 'sealhand-'));
  const save = async (button: string): Promise<string> => {
    const saving = other.waitForEvent('download');
    await other.getByRole('button', { name: button }).click();
    const download = await saving;
    const path = join(folder, nameOf(download));
    await writeFile(path, await contentOf(download));
    return path;
  };
  const locked = await save('Save the locked file');
  const key = await save('Save the key');
  const output = join(folder, 'my report.txt');
  await promisify(execFile)(age ?? '', ['-d', '-i', key, '-o', output, locked]);
  expect(await readFile(output, 'utf8')).toBe('opened without Sealhand');
});
