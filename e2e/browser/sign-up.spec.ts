import { emailed, newEmail } from '../stack/mail.ts';
import {
  accountTab,
  askForCode,
  confirmEmail,
  expect,
  fillNewAccount,
  PASSWORD,
  signIn,
  signUp,
  takeRecoveryKey,
  test,
  testWithRoutes,
} from './fixtures.ts';

const HOUR = 60 * 60_000;

/** The button leads to the address in the email. Like a real click, it comes from another site. */
async function linkIn(email: string): Promise<string> {
  const { link, code, subject } = await emailed(email);
  expect(subject).toBe(`Your Sealhand code: ${code}`);
  if (!link) throw new Error('No button in the email');
  return link;
}

test('the button in the email confirms at once, and the first tab goes on too', async ({
  page,
  context,
}) => {
  // A plus is easily lost in an address, where it can mean a space.
  const email = newEmail().replace('@', '+work@');
  await page.goto('/sign-up');
  await askForCode(page, email);
  const link = await linkIn(email);
  const tab = await context.newPage();
  await tab.goto(link);
  await expect(tab.getByRole('heading', { name: 'Set up your account' })).toBeVisible();
  await expect(tab.getByText(email, { exact: true })).toBeVisible();
  // Neither the address bar nor the history keeps the code.
  expect(new URL(tab.url()).hash).toBe('');
  await expect(page.getByRole('heading', { name: 'Set up your account' })).toBeVisible();

  // Pressing the button again finds the code used, but this browser was confirmed.
  await tab.goto('about:blank');
  await tab.goto(link);
  await expect(tab.getByRole('heading', { name: 'Set up your account' })).toBeVisible();
  await fillNewAccount(tab);
  await tab.getByRole('button', { name: 'Create account' }).click();
  await takeRecoveryKey(tab);
  await expect(tab.getByRole('heading', { name: 'Hello, Ana.' })).toBeVisible();
  // Nothing about the sign-up is left behind.
  expect(await tab.evaluate(() => localStorage.getItem('confirming'))).toBeNull();
});

test('on another device the button asks first, and works only once', async ({ page, other }) => {
  const email = newEmail();
  await page.goto('/sign-up');
  await askForCode(page, email);
  const link = await linkIn(email);

  await other.goto(link);
  await expect(other.getByRole('heading', { name: 'Is this your email?' })).toBeVisible();
  await expect(other.getByText(email)).toBeVisible();
  // Opening the page used nothing up, so a reload still works.
  await other.reload();
  await other.getByRole('button', { name: 'Yes, go on here' }).click();
  await expect(other.getByRole('heading', { name: 'Set up your account' })).toBeVisible();

  // The first device was not confirmed by that.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.goto('about:blank');
  await page.goto(link);
  await expect(page.getByRole('heading', { name: 'This button no longer works' })).toBeVisible();
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: 'Send a new code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.getByLabel('8-digit code').fill((await emailed(email)).code);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Set up your account' })).toBeVisible();
});

test('a sign-up goes on after closing the page, but never keeps the password', async ({
  page,
  context,
}) => {
  const email = newEmail();
  await page.goto('/sign-up');
  await askForCode(page, email);
  await page.reload();
  await expect(page.getByText(`A code is on its way to ${email}`)).toBeVisible();
  await page.getByLabel('8-digit code').fill((await emailed(email)).code);
  await page.getByRole('button', { name: 'Continue' }).click();
  await fillNewAccount(page);
  await page.close();

  const later = await context.newPage();
  await later.goto('/sign-up');
  await expect(later.getByRole('heading', { name: 'Set up your account' })).toBeVisible();
  await expect(later.getByLabel('First name')).toHaveValue('Ana');
  await expect(later.getByLabel('Last name')).toHaveValue('Khan');
  await expect(later.getByLabel('Password', { exact: true })).toHaveValue('');
  expect(await later.evaluate(() => JSON.stringify(localStorage))).not.toContain(PASSWORD);

  // Someone else at this computer can start over, and the first address is then really gone.
  await later.getByRole('button', { name: 'Use another email' }).click();
  await expect(later.getByLabel('Email')).toHaveValue('');
  const status = await later.evaluate(async () => (await fetch('/api/account/code')).status);
  expect(status).toBe(401);
});

test('someone who comes back too late confirms again and keeps what they typed', async ({
  page,
}) => {
  const email = newEmail();
  await page.goto('/sign-up');
  await confirmEmail(page, email);
  await page.getByLabel('First name').fill('Ana');
  // The server's clock cannot be moved from here, so the session is lost in another way.
  await page.context().clearCookies();
  await page.reload();
  await expect(page.getByText('Welcome back.', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveValue(email);
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('8-digit code').fill((await emailed(email)).code);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('First name')).toHaveValue('Ana');

  await page.evaluate((ago) => {
    const kept = JSON.parse(localStorage.getItem('confirming') ?? '{}') as { sentAt: number };
    localStorage.setItem('confirming', JSON.stringify({ ...kept, sentAt: kept.sentAt - ago }));
  }, 25 * HOUR);
  await page.reload();
  await expect(page.getByLabel('Email')).toHaveValue('');
});

test('a recovery key that was never saved is made again after signing in', async ({ page }) => {
  const email = newEmail();
  await page.goto('/sign-up');
  await confirmEmail(page, email);
  await fillNewAccount(page);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Save your recovery key' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your account is ready' })).toBeVisible();
  await signIn(page, email, PASSWORD);
  const reminder = page.getByText('You never saved your first recovery key');
  await expect(reminder).toBeVisible();
  await page.getByRole('button', { name: 'Make a new recovery key' }).click();
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Make it now' }).click();
  await takeRecoveryKey(page);
  await expect(reminder).toBeHidden();
  await accountTab(page, 'Overview').click();
  await expect(page.getByRole('heading', { name: 'Hello, Ana.' })).toBeVisible();
});

test('recovery takes the button too, and a sign-up can turn into one', async ({ page, other }) => {
  const { email } = await signUp(page);
  await other.goto('/recover');
  await askForCode(other, email);
  const link = await linkIn(email);
  expect(new URL(link).pathname).toBe('/recover');
  await other.goto(link);
  await expect(other.getByRole('heading', { name: 'Use your recovery key' })).toBeVisible();
  // Signing up with it says that there is an account, without another code in between.
  await other.goto('/sign-up');
  await expect(other.getByRole('heading', { name: 'You already have an account' })).toBeVisible();
  await other.getByRole('link', { name: 'Use my recovery key' }).click();
  await expect(other.getByRole('heading', { name: 'Use your recovery key' })).toBeVisible();

  // Someone who is signed in is not confirmed into a new account.
  await page.goto(link.replace('/recover', '/sign-up'));
  await expect(page).toHaveURL(/\/account$/);
});

testWithRoutes('going on waits for the connection instead of starting over', async ({ page }) => {
  const email = newEmail();
  await page.goto('/sign-up');
  await confirmEmail(page, email);
  await expect(page.getByRole('heading', { name: 'Set up your account' })).toBeVisible();
  await page.route('**/api/account/code', (route) =>
    route.fulfill({ status: 503, json: { error: { code: 'unavailable', message: 'x' } } }),
  );
  await page.reload();
  const again = page.getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible();
  await page.unroute('**/api/account/code');
  await again.click();
  await expect(page.getByRole('heading', { name: 'Set up your account' })).toBeVisible();
});
