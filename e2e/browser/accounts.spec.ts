import { newEmail } from '../stack/mail.ts';
import {
  accountTab,
  chooseFile,
  confirmEmail,
  contentOf,
  expect,
  fillNewAccount,
  PASSWORD,
  sendFile,
  signIn,
  signUp,
  takeRecoveryKey,
  test,
  testWithRoutes,
  textFile,
  unlock,
} from './fixtures.ts';

const NEW_PASSWORD = 'violet harbour signal';

test('sent files are listed, stay private and can be stopped', async ({ page, other }) => {
  await signUp(page);
  await accountTab(page, 'Sent files').click();
  await expect(page.getByRole('heading', { name: 'Nothing sent yet' })).toBeVisible();

  await page.getByRole('link', { name: 'Send something new' }).click();
  await expect(page.getByText('Up to 50 MB')).toBeVisible();
  await chooseFile(page, textFile('Contract.txt', 'signed'));
  await page.getByText('7 days').click();
  await page.getByRole('button', { name: 'Seal and get link' }).click();
  await expect(page.getByRole('heading', { name: 'Sealed and ready' })).toBeVisible();
  const link = await page.getByLabel('Send this link').inputValue();

  await accountTab(page, 'Sent files').click();
  await expect(page.getByRole('heading', { name: 'Contract.txt' })).toBeVisible();
  await expect(page.getByText('Not opened yet')).toBeVisible();

  // Reloading forgets the keys, so the name is unreadable until the password is typed.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Name locked' })).toBeVisible();
  await unlock(page);
  await expect(page.getByRole('heading', { name: 'Contract.txt' })).toBeVisible();

  await page.getByRole('button', { name: 'Stop the link for Contract.txt' }).click();
  await page.getByRole('button', { name: 'Stop for good' }).click();
  await expect(page.getByText('Stopped', { exact: true })).toBeVisible();
  await other.goto(link);
  await expect(other.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();
});

testWithRoutes('a lost answer while signing up does not lose the account', async ({ page }) => {
  const email = newEmail();
  await page.goto('/sign-up');
  await confirmEmail(page, email);
  await fillNewAccount(page);
  await page.route('**/api/account', async (route) => {
    await route.fetch();
    await route.abort();
  });
  const create = page.getByRole('button', { name: 'Create account' });
  await create.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.unroute('**/api/account');
  await create.click();
  await expect(page.getByRole('alert')).toContainText('already exists from your first try');
  await signIn(page, email, PASSWORD);
  await expect(page.getByText('You never saved your first recovery key')).toBeVisible();
});

test('a forgotten password is recovered with the key', async ({ page, other }) => {
  const { email, recoveryKey } = await signUp(page);

  await signIn(other, email, 'not the password');
  await expect(other.getByRole('alert')).toContainText('That email or password is not right');
  await other.getByRole('link', { name: 'Forgot your password?' }).click();
  await expect(other.getByRole('heading', { name: 'Get back into your account.' })).toBeVisible();
  await expect(other.getByRole('main')).toBeFocused();
  await confirmEmail(other, email);
  await expect(other.getByRole('heading', { name: 'Use your recovery key' })).toBeFocused();
  await other.getByLabel('Recovery key').fill(recoveryKey.slice(0, 20));
  await other.getByLabel('New password').fill(NEW_PASSWORD);
  await expect(other.getByText(/has a typo or is incomplete/)).toBeVisible();
  await expect(other.getByRole('button', { name: 'Set new password' })).toBeDisabled();
  await other.getByLabel('Recovery key').fill(recoveryKey.toLowerCase());
  await other.getByRole('button', { name: 'Set new password' }).click();
  await expect(other.getByRole('heading', { name: 'Hello, Ana.' })).toBeVisible();

  // The first device was signed out by the recovery, and sending there still works.
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await sendFile(page, textFile('note.txt', 'still fine'));
});

test('a session that ended elsewhere is explained when sending', async ({ page, other }) => {
  const { email } = await signUp(page);
  await accountTab(page, 'Send').click();
  await chooseFile(page, textFile('note.txt', 'hello'));

  await signIn(other, email, PASSWORD);
  await accountTab(other, 'Settings').click();
  await other.getByRole('button', { name: 'Change password' }).click();
  await other.getByLabel('Current password').fill(PASSWORD);
  await other.getByLabel('New password').fill(NEW_PASSWORD);
  await other.getByRole('button', { name: 'Save new password' }).click();
  await expect(other.getByText('Password changed.')).toBeVisible();

  await page.getByRole('button', { name: 'Seal and get link' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByText(/You were signed out\. Your session was over/)).toBeVisible();
});

test('settings change the keys, export the data and delete the account', async ({ page }) => {
  // Prepares a password seven times, which is slow on purpose.
  test.slow();
  const { email } = await signUp(page);
  await sendFile(page, textFile('Lease.txt', 'signed'));
  // sendFile loads the page afresh, so the account is locked again.
  await page.goto('/account/settings');
  await unlock(page);

  await page.getByRole('button', { name: 'Make a new recovery key' }).click();
  await page.getByLabel('Your password').fill('wrong one entirely');
  await page.getByRole('button', { name: 'Make it now' }).click();
  await expect(page.getByRole('alert')).toContainText('not your current password');
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Make it now' }).click();
  await takeRecoveryKey(page);

  const saved = async (format: string): Promise<string> => {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: format }).click(),
    ]);
    return (await contentOf(download)).toString();
  };
  expect(JSON.parse(await saved('Everything (JSON)'))).toMatchObject({
    email,
    profile: { first: 'Ana', last: 'Khan' },
    sentFiles: [{ state: 'ready', name: null }],
  });
  expect(await saved('Spreadsheet (CSV)')).toContain('Sent by link');

  await page.getByRole('main').getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await signIn(page, email, PASSWORD);
  await accountTab(page, 'Settings').click();
  await page.getByRole('button', { name: 'Delete account' }).click();
  await expect(page.getByRole('button', { name: 'Delete my account for good' })).toBeDisabled();
  const confirm = page.getByLabel('Your password').last();
  await confirm.fill(PASSWORD);
  await page.getByRole('button', { name: 'Delete my account for good' }).click();
  await expect(page.getByRole('heading', { name: 'Your account is deleted.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();

  await signIn(page, email, PASSWORD);
  await expect(page.getByRole('alert')).toContainText('That email or password is not right');
});
