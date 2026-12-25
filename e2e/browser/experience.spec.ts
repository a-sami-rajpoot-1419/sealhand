import AxeBuilder from '@axe-core/playwright';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  createLink,
  encryptFile,
  generateKeyPair,
  randomBytes,
  sealReportKey,
  toBase64Url,
} from '@sealhand/crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { emailedCode, newEmail } from '../stack/mail.ts';
import { authenticatorCode } from '../stack/totp.ts';
import {
  accountTab,
  chooseFile,
  confirmEmail,
  contentOf,
  expect,
  fillNewAccount,
  PASSWORD,
  signIn,
  signUp,
  takeRecoveryKey,
  test,
  textFile,
  unlock,
} from './fixtures.ts';

test('buttons wait until a form is complete, and each field says what is wrong', async ({
  page,
}) => {
  await page.goto('/sign-in');
  const button = page.getByRole('button', { name: 'Sign in' });
  await expect(button).toBeDisabled();
  await page.getByLabel('Email').fill('ana@');
  await page.getByLabel('Password', { exact: true }).fill('x');
  await expect(page.getByText(/That is not a full email address/)).toBeVisible();
  await expect(button).toBeDisabled();
  await page.getByLabel('Email').fill('ana@example.com');
  await expect(page.getByText(/That is only an example/)).toBeVisible();
  await page.getByLabel('Email').fill('ana+tag@mail.test');
  await expect(button).toBeEnabled();
});

test('an authenticator app is set up, asked for, and removed', async ({ page, other }) => {
  test.slow();
  const { email } = await signUp(page);
  await accountTab(page, 'Settings').click();
  await page.getByRole('button', { name: 'Set up an authenticator app' }).click();
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('img', { name: /QR code/ })).toBeVisible();
  const secret = await page.getByRole('textbox', { name: 'Key to type in by hand' }).inputValue();
  const digits = page.getByLabel('The 6 digits your app shows now');
  await digits.fill('000000');
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await digits.fill(authenticatorCode(secret, -1));
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByRole('heading', { name: 'Save your backup codes' })).toBeVisible();
  const [backup = ''] = await page
    .getByTestId('backup-codes')
    .getByRole('listitem')
    .allInnerTexts();
  await page.getByRole('button', { name: 'Save as a file' }).click();
  await page.getByLabel(/I have saved them/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('10 backup codes left')).toBeVisible();

  await signIn(other, email, PASSWORD);
  await expect(other.getByRole('heading', { name: 'One more step' })).toBeFocused();
  const factor = other.getByLabel('Code from your authenticator app');
  await factor.fill('123456');
  await other.getByRole('button', { name: 'Sign in' }).click();
  await expect(other.getByRole('alert')).toBeVisible();
  await factor.fill(backup);
  await other.getByRole('button', { name: 'Sign in' }).click();
  await expect(other.getByRole('heading', { name: 'Hello, Ana.' })).toBeVisible();

  // A reload locks the account. This device already gave a code, so the password is enough.
  await other.reload();
  await unlock(other);
  await expect(other.getByRole('heading', { name: 'Hello, Ana.' })).toBeVisible();

  await accountTab(other, 'Settings').click();
  await expect(other.getByText('9 backup codes left')).toBeVisible();
  await other.getByRole('button', { name: 'Turn off' }).click();
  await other.getByLabel('Your password').fill(PASSWORD);
  await other.getByLabel('Code from your authenticator app').fill(authenticatorCode(secret, 1));
  await other.getByRole('button', { name: 'Turn off and remove' }).click();
  await expect(other.getByRole('button', { name: 'Set up an authenticator app' })).toBeVisible();
});

test('the email address is changed after a code sent to the new one', async ({ page }) => {
  await signUp(page);
  const next = newEmail();
  await accountTab(page, 'Settings').click();
  await page.getByRole('button', { name: 'Change email' }).click();
  await page.getByLabel('New email').fill(next);
  await page.getByRole('button', { name: 'Send a code' }).click();
  await page.getByLabel('8-digit code').fill(await emailedCode(next));
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Change to this email' }).click();
  await expect(page.getByText('Email changed.')).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back.' })).toBeVisible();
  await signIn(page, next, PASSWORD);
  // Signing in leads back to the page someone was on, which can be Settings here.
  await accountTab(page, 'Overview').click();
  await expect(page.getByRole('heading', { name: 'Hello, Ana.' })).toBeVisible();
});

test('nobody at the computer for 15 minutes means signed out', async ({ page, browserName }) => {
  await page.clock.install();
  await signUp(page);
  await page.clock.fastForward('14:30');
  // Safari sends this when the page changes under a mouse that nobody touches. The others do not, so
  // there it is made up. In WebKit both would look like a pointer going from one place to another.
  if (browserName !== 'webkit') {
    await page.evaluate(() => {
      const still = { bubbles: true, clientX: 5, clientY: 5 };
      for (let i = 0; i < 2; i++) window.dispatchEvent(new PointerEvent('pointermove', still));
    });
  }
  await page.clock.runFor(2000);
  await expect(page.getByText('Are you still there?')).toBeVisible();
  await page.getByRole('button', { name: 'Stay signed in' }).click();
  await expect(page.getByText('Are you still there?')).toHaveCount(0);
  await page.clock.fastForward('10:00');
  await expect(page.getByRole('heading', { name: 'Hello, Ana.' })).toBeVisible();
  await page.clock.fastForward('05:30');
  await expect(page.getByText(/nothing happened for 15 minutes/)).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/sign-in');
  // The server ended the session too.
  expect((await page.request.get('/api/account')).status()).toBe(401);
});

test('a visitor without an account is never signed out or asked', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await page.clock.fastForward('20:00');
  await expect(page.getByText('Are you still there?')).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/');
});

test('the send form delivers to an inbox link, and both sides keep a history', async ({
  page,
  other,
}) => {
  test.slow();
  await signUp(page);
  await accountTab(page, 'Inbox').click();
  await page.getByRole('button', { name: 'Make my inbox link' }).click();
  const link = await page.getByLabel('Your inbox link').inputValue();

  await signUp(other);
  await accountTab(other, 'Send').click();
  await chooseFile(other, textFile('Offer.txt', 'an offer'));
  await other.getByLabel('Send to an inbox link').click();
  await expect(other.getByLabel('Open once')).toBeDisabled();
  await expect(other.getByLabel('Add a password')).toBeDisabled();
  const send = other.getByRole('button', { name: 'Seal and send' });
  await expect(send).toBeDisabled();
  await other.getByLabel('Their inbox link').fill(link.slice(0, link.indexOf('#')));
  await expect(other.getByText(/not a complete inbox link/)).toBeVisible();
  await other.getByLabel('Their inbox link').fill(link);
  await expect(other.getByRole('img', { name: 'The seal of this inbox' })).toBeVisible();
  await other.getByLabel('Note (optional)').fill('As we agreed');
  await send.click();
  await expect(other.getByRole('heading', { name: 'Delivered' })).toBeFocused();
  await expect(other.getByText('They will see it there when they sign in.')).toBeVisible();

  await accountTab(other, 'Sent files').click();
  await expect(other.getByRole('heading', { name: 'Offer.txt' })).toBeVisible();
  await expect(other.getByText('Not opened yet')).toBeVisible();

  await page.getByRole('button', { name: 'Check for new files' }).click();
  await expect(page.getByText('As we agreed')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Unopened (1)' })).toBeVisible();
  const saving = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Open and save Offer.txt' }).click();
  expect((await contentOf(await saving)).toString()).toBe('an offer');
  await page.getByRole('button', { name: 'Opened (1)' }).click();
  await expect(page.getByRole('heading', { name: 'Offer.txt' })).toBeVisible();

  await accountTab(other, 'Overview').click();
  await accountTab(other, 'Sent files').click();
  await expect(other.getByText('Opened', { exact: true })).toBeVisible();
  await other.getByRole('button', { name: 'Take back Offer.txt' }).click();
  await other.getByRole('button', { name: 'Remove Offer.txt from this list' }).click();
  await expect(other.getByRole('heading', { name: 'Offer.txt' })).toHaveCount(0);
});

test('a page seen before still opens without a connection', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'only here does "offline" reach the helper too');
  await page.goto('/help');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  // The helper is there from the second visit on.
  await page.goto('/help/limits');
  await expect
    .poll(() => page.evaluate(async () => Boolean(await caches.match('/help/limits'))))
    .toBe(true);
  await page.context().setOffline(true);
  await page.goto('/help/limits');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // Nothing private may ever be kept.
  const kept = await page.evaluate(async () => {
    const all = await Promise.all(
      (await caches.keys()).map(async (n) => (await caches.open(n)).keys()),
    );
    return all.flat().map(({ url }) => new URL(url).pathname);
  });
  expect(kept.filter((path) => /^\/(api|s|to|account|review)(\/|$)/.test(path))).toEqual([]);
  await page.context().setOffline(false);
});

/** A file whose key was shared with a reviewer, whose own key is made here. */
async function reportedFile(request: APIRequestContext, origin: string) {
  const reviewer = await generateKeyPair();
  const link = await createLink();
  const text = 'You won! Send your card number.';
  const info = { name: 'prize.txt', type: 'text/plain' };
  const sealed = await encryptFile(new Blob([text]).stream(), info, link.keys.recipient);
  const body = await new Response(sealed.stream as ReadableStream<Uint8Array<ArrayBuffer>>).bytes();
  const manageToken = toBase64Url(randomBytes(32));
  const url = `${origin}/api/shares`;
  const headers = { origin, authorization: `Bearer ${manageToken}` };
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
  await request.put(part, { headers, data: Buffer.from(body) });
  const done = { sealedMetadata: toBase64Url(await sealed.metadata) };
  await request.post(`${url}/${link.shareId}/complete`, { headers, data: done });
  const sealedKey = await sealReportKey(link.shareId, link.keys.identity, reviewer.recipient);
  const report = {
    reason: 'fraud',
    details: 'Asks for my <b>card</b>',
    linkToken: link.tokens.linkToken,
    sealedKey: toBase64Url(sealedKey),
  };
  const answer = await request.post(`${url}/${link.shareId}/report`, {
    headers: { origin },
    data: report,
  });
  expect(answer.ok(), await answer.text()).toBe(true);
  return { id: link.shareId, text, reviewKey: reviewer.identity };
}

async function reviewLink(page: Page, id: string): Promise<string> {
  const folder = fileURLToPath(new URL('../../supabase', import.meta.url));
  const { stdout } = await promisify(execFile)(
    process.execPath,
    ['--env-file-if-exists=.env', 'moderate.ts', 'link', id],
    { cwd: folder },
  );
  const token = /#([\w-]+)/.exec(stdout)?.[1] ?? '';
  return `${new URL(page.url()).origin}/review#${token}`;
}

test('a report is reviewed once, with its own link', async ({ page, other, request }) => {
  await page.goto('/');
  const { origin } = new URL(page.url());
  const { id, text, reviewKey } = await reportedFile(request, origin);
  const link = await reviewLink(page, id);
  await page.goto(link);
  await page.getByRole('button', { name: 'Start review' }).click();
  await expect(page.getByText('Asks for my <b>card</b>')).toBeVisible();
  const block = page.getByLabel('Remove the file and block the sender');
  await expect(block).toBeDisabled();

  // The link is used up, also for someone who got hold of the email.
  await other.goto(link);
  await other.getByRole('button', { name: 'Start review' }).click();
  await expect(other.getByRole('alert')).toContainText('already used');
  await other.goto('/review');
  await expect(other.getByRole('heading', { name: 'No review is open here' })).toBeVisible();

  const sent: string[] = [];
  page.on('request', (asked) => sent.push(`${asked.url()} ${asked.postData() ?? ''}`));
  await page.getByLabel('Report key').fill('not the key');
  await page.getByRole('button', { name: 'Open the file' }).click();
  await expect(page.getByRole('alert')).toContainText('That does not open it');
  await page.getByLabel('Report key').fill(reviewKey);
  await page.getByRole('button', { name: 'Open the file' }).click();
  await expect(page.getByTestId('suspect-text')).toHaveText(text);
  await expect(page.getByText('prize.txt')).toBeVisible();
  expect(sent.join()).not.toContain(reviewKey);

  await expect(page.getByRole('button', { name: 'Confirm and close' })).toBeDisabled();
  await block.check();
  await page.getByRole('button', { name: 'Confirm and close' }).click();
  await expect(page.getByRole('heading', { name: 'Decided' })).toBeFocused();
  await page.goto('/review');
  await expect(page.getByRole('heading', { name: 'No review is open here' })).toBeVisible();
});

test('the country is found by typing, at sign-up and in the settings', async ({ page }) => {
  await page.goto('/sign-up');
  await confirmEmail(page, newEmail());
  const country = page.getByRole('combobox', { name: 'Country or region (optional)' });
  const options = page.getByRole('option');
  await country.click();
  await expect(options).toHaveCount(243);
  await expect(country).toHaveAttribute('aria-expanded', 'true');

  // Each letter narrows it down.
  await country.pressSequentially('u');
  const first = await options.count();
  await country.pressSequentially('nited');
  await expect(options.first()).toHaveText('United Arab Emirates');
  expect(await options.count()).toBeLessThan(first);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  // Text that is no country cannot stay, and Enter does not send the form with it.
  await country.fill('Atlantis');
  await expect(options).toHaveCount(0);
  await expect(page.getByText('No country found.').first()).toBeVisible();
  await country.press('Enter');
  await country.press('Tab');
  await expect(country).toHaveValue('');

  // By keyboard.
  await country.fill('uni');
  await country.press('ArrowDown');
  await country.press('ArrowUp');
  await country.press('Enter');
  await expect(country).toHaveValue('United Arab Emirates');
  await expect(country).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: 'Clear the choice' }).click();
  await expect(country).toHaveValue('');

  await country.fill('pak');
  await options.filter({ hasText: 'Pakistan' }).click();
  await expect(country).toHaveValue('Pakistan');
  await fillNewAccount(page);
  await page.getByRole('button', { name: 'Create account' }).click();
  await takeRecoveryKey(page);

  await accountTab(page, 'Settings').click();
  await expect(country).toHaveValue('Pakistan');
  await country.fill('turkey');
  await country.press('Escape');
  await expect(country).toHaveValue('Pakistan');
  await country.fill('turkey');
  await country.press('Enter');
  const form = page.locator('form').filter({ has: country });
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByText('Saved.')).toBeVisible();
  await page.reload();
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(country).toHaveValue('Türkiye');
});
