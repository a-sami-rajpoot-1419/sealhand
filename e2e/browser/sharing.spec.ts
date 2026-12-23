import { chooseFile, contentOf, expect, nameOf, sendFile, test, textFile } from './fixtures.ts';

const OPEN = { name: 'Open and save the file' };

test('a file with a password reaches the other person once', async ({ page, other }) => {
  const text = 'Tax return, final.\n'.repeat(5000);
  const link = await sendFile(page, textFile('Tax return 2026 ✓.txt', text), 'plum kettle');

  await other.goto(link);
  await expect(other.getByRole('heading', { name: 'A sealed file is waiting' })).toBeVisible();
  expect(other.url(), 'the key leaves the address bar').not.toContain('#');
  await other.reload();
  await expect(other.getByText('This link opens once')).toBeVisible();

  await other.getByRole('button', OPEN).click();
  await expect(other.getByText('Enter the password the sender gave you')).toBeVisible();
  const password = other.getByLabel('Password from the sender');
  await password.fill('wrong guess');
  await other.getByRole('button', OPEN).click();
  await expect(other.getByRole('alert')).toContainText('That password is not right');

  await password.fill('plum kettle');
  const [download] = await Promise.all([
    other.waitForEvent('download'),
    other.getByRole('button', OPEN).click(),
  ]);
  expect(nameOf(download)).toBe('Tax return 2026 ✓.txt');
  expect((await contentOf(download)).toString()).toBe(text);
  await expect(other.getByRole('heading', { name: 'Opened and saved' })).toBeFocused();

  const seal = { name: 'The seal for this file' };
  const shape = (p: typeof page) =>
    p
      .getByRole('img', seal)
      .evaluate((svg) => [...svg.querySelectorAll('path')].map((path) => path.getAttribute('d')));
  expect(await shape(other)).toEqual(await shape(page));

  await other.reload();
  await expect(other.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();
});

test('a dropped connection does not lose the file', async ({ page, other }) => {
  const link = await sendFile(page, textFile('photo.txt', 'pixels'));
  await other.goto(link);
  await expect(other.getByRole('button', OPEN)).toBeVisible();
  await other.route('**/parts/*', (route) => route.abort());
  await other.getByRole('button', OPEN).click();
  const heading = other.getByRole('heading', { name: 'The file is not saved yet' });
  await expect(heading).toBeVisible({ timeout: 30_000 });

  await other.unroute('**/parts/*');
  const [download] = await Promise.all([
    other.waitForEvent('download'),
    other.getByRole('button', { name: 'Try the download again' }).click(),
  ]);
  expect((await contentOf(download)).toString()).toBe('pixels');
});

test('a stopped link and an incomplete link say so', async ({ page, other }) => {
  const link = await sendFile(page, textFile('note.txt', 'hello'));
  await other.goto(link.slice(0, link.indexOf('#') + 9));
  await expect(other.getByRole('heading', { name: 'Part of this link is missing' })).toBeVisible();

  await page.getByRole('button', { name: 'Stop this link' }).click();
  await expect(page.getByRole('heading', { name: 'Link stopped' })).toBeFocused();
  await other.goto(link);
  await expect(other.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();
});

test('checking a link offline does not use it up', async ({ page, other }) => {
  const link = await sendFile(page, textFile('note.txt', 'hello'));
  await other.route('**/peek', (route) => route.abort());
  await other.goto(link);
  await expect(other.getByRole('heading', { name: 'We could not check this link' })).toBeVisible({
    timeout: 30_000,
  });
  await other.unroute('**/peek');
  await other.getByRole('button', { name: 'Try again' }).click();
  await expect(other.getByRole('button', OPEN)).toBeVisible();
});

test('sending while offline is explained, and works after reconnecting', async ({ page }) => {
  await page.goto('/');
  await chooseFile(page, textFile('note.txt', 'hello'));
  await page.context().setOffline(true);
  const seal = page.getByRole('button', { name: 'Seal and get link' });
  await seal.click();
  await expect(page.getByRole('alert')).toContainText('You are offline');
  await page.context().setOffline(false);
  await seal.click();
  await expect(page.getByRole('heading', { name: 'Sealed and ready' })).toBeVisible();
});

test('full storage is explained and nothing typed is lost', async ({ page }) => {
  await page.route('**/api/shares', (route) =>
    route.fulfill({
      status: 503,
      json: {
        error: {
          code: 'at_capacity',
          message: 'Our storage is full right now.',
          requestId: 'test',
        },
      },
    }),
  );
  await page.goto('/');
  await chooseFile(page, textFile('note.txt', 'hello'));
  await page.getByText('1 hour').click();
  await page.getByRole('button', { name: 'Seal and get link' }).click();
  await expect(page.getByRole('alert')).toContainText('storage is full', { timeout: 30_000 });
  await expect(page.getByLabel('1 hour')).toBeChecked();
});
