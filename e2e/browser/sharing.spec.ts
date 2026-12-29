import {
  chooseFile,
  contentOf,
  damageParts,
  expect,
  nameOf,
  sendFile,
  test,
  testWithRoutes,
  textFile,
} from './fixtures.ts';

const OPEN = { name: 'Open it' };

test('a file with a password reaches the other person once', async ({ page, other }) => {
  const text = 'Tax return, final.\n'.repeat(5000);
  const link = await sendFile(page, textFile('Tax return 2026 ✓.txt', text), 'plum kettle');
  const seal = { name: 'The seal for this file' };
  const shape = (p: typeof page) =>
    p
      .getByRole('img', seal)
      .evaluate((svg) => [...svg.querySelectorAll('path')].map((path) => path.getAttribute('d')));
  // Read now, because the sender's page shows no seal any more once the link is used up.
  const sent = await shape(page);

  await other.goto(link);
  await expect(other.getByRole('heading', { name: 'Something sealed is waiting' })).toBeVisible();
  expect(other.url(), 'the key leaves the address bar').not.toContain('#');
  await other.reload();
  await expect(other.getByText('This link opens once')).toBeVisible();

  await expect(other.getByRole('button', OPEN)).toBeDisabled();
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

  expect(await shape(other)).toEqual(sent);

  await other.reload();
  await expect(other.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();
});

testWithRoutes('a dropped connection does not lose the file', async ({ page, other }) => {
  const link = await sendFile(page, textFile('photo.txt', 'pixels'));
  await other.goto(link);
  await expect(other.getByRole('button', OPEN)).toBeVisible();
  await other.route('**/parts/*', (route) => route.abort());
  await other.getByRole('button', OPEN).click();
  const heading = other.getByRole('heading', { name: 'It is not here yet' });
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

testWithRoutes('checking a link offline does not use it up', async ({ page, other }) => {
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

testWithRoutes(
  'sending while offline is explained, and works after reconnecting',
  async ({ page }) => {
    await page.goto('/');
    await chooseFile(page, textFile('note.txt', 'hello'));
    await page.context().setOffline(true);
    const seal = page.getByRole('button', { name: 'Seal and get link' });
    await seal.click();
    await expect(page.getByRole('alert')).toContainText('You are offline');
    await page.context().setOffline(false);
    await seal.click();
    await expect(page.getByRole('heading', { name: 'Sealed and ready' })).toBeVisible();
  },
);

testWithRoutes('full storage is explained and nothing typed is lost', async ({ page }) => {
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

test('a text is shown on the page, and the sender sees that it was opened', async ({
  page,
  other,
}) => {
  const text = 'Wi-Fi: <b>harbour</b> & "lamp"\n\n  second line ✓';
  await page.goto('/');
  await page.getByRole('tab', { name: 'Text' }).click();
  await expect(page.getByRole('button', { name: 'Seal and get link' })).toBeDisabled();
  const entry = page.getByLabel('Your text');
  await entry.fill(text);
  // A look at the other tab loses nothing.
  await page.getByRole('tab', { name: 'File' }).click();
  await page.getByRole('tab', { name: 'Text' }).click();
  await expect(entry).toHaveValue(text);
  await page.getByRole('button', { name: 'Seal and get link' }).click();
  await expect(page.getByRole('heading', { name: 'Sealed and ready' })).toBeFocused();
  await expect(page.getByText('Not opened yet')).toBeVisible();

  let downloads = 0;
  other.on('download', () => downloads++);
  await other.goto(await page.getByLabel('Send this link').inputValue());
  await expect(other.getByRole('button', OPEN)).toBeVisible();
  await expect(other.getByTestId('opened-text')).toHaveCount(0);
  await other.getByRole('button', OPEN).click();
  await expect(other.getByRole('heading', { name: 'Here is the text' })).toBeFocused();
  expect(await other.getByTestId('opened-text').evaluate((node) => node.textContent)).toBe(text);
  await expect(other.getByTestId('opened-text').locator('b')).toHaveCount(0);
  expect(downloads).toBe(0);
  const [download] = await Promise.all([
    other.waitForEvent('download'),
    other.getByRole('button', { name: 'Save it as a file' }).click(),
  ]);
  expect(nameOf(download)).toBe('Message.txt');
  expect((await contentOf(download)).toString()).toBe(text);

  await expect(page.getByRole('heading', { name: 'It was opened', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop this link' })).toHaveCount(0);
  await expect(page.getByLabel('Send this link')).toHaveCount(0);
  await page.getByRole('button', { name: 'Send a new one' }).click();
  await expect(page.getByRole('tab', { name: 'Text' })).toBeVisible();
  await expect(entry).toHaveValue('');
});

test('a shown text is copied with one button', async ({ page, other, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium lets a test read the clipboard');
  await other.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page.getByRole('tab', { name: 'Text' }).click();
  await page.getByLabel('Your text').fill('line one\nline two');
  await page.getByRole('button', { name: 'Seal and get link' }).click();
  await other.goto(await page.getByLabel('Send this link').inputValue());
  await other.getByRole('button', OPEN).click();
  await other.getByTestId('opened-text').hover();
  const copy = other.getByRole('button', { name: 'Copy the text' });
  await expect(copy).toHaveCSS('opacity', '1');
  await copy.click();
  await expect(other.getByText('Copied.')).toBeVisible();
  expect(await other.evaluate(() => navigator.clipboard.readText())).toBe('line one\nline two');
});

testWithRoutes(
  'a link that opens more than once keeps its timer until it ends',
  async ({ page, other }) => {
    await page.goto('/');
    await chooseFile(page, textFile('note.txt', 'hello'));
    await page.getByLabel('Open once').click();
    await page.getByRole('button', { name: 'Seal and get link' }).click();
    await other.goto(await page.getByLabel('Send this link').inputValue());
    await other.getByRole('button', OPEN).click();
    await expect(page.locator('dl').getByText('Opened once')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Stop this link' })).toBeVisible();
    await page.route('**/status', async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as object;
      return route.fulfill({ json: { ...body, state: 'guessed' } });
    });
    const ended = page.getByRole('heading', { name: 'Ended after 20 wrong passwords' });
    await expect(ended).toBeVisible();
    await expect(page.getByRole('button', { name: 'Stop this link' })).toHaveCount(0);
  },
);

test('a new password is hidden, checked while typing, and can be suggested', async ({ page }) => {
  await page.goto('/');
  await chooseFile(page, textFile('note.txt', 'hello'));
  await page.getByLabel('Add a password').click();
  const password = page.getByLabel('Password', { exact: true });
  await expect(password).toHaveAttribute('type', 'password');
  await expect(password).toHaveAttribute('autocomplete', 'new-password');
  const rule = (text: string) => page.getByRole('listitem').filter({ hasText: text });
  await password.fill('password1');
  await expect(rule('8 to 128 characters')).toContainText('done');
  await expect(rule('Not a common or repeated password')).toContainText('not yet');
  await password.blur();
  await expect(page.getByText('one of the first passwords people try')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Seal and get link' })).toBeDisabled();

  const eye = page.getByRole('button', { name: 'Show password' });
  await eye.hover();
  await expect(eye).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.getByRole('button', { name: 'Suggest a strong password' }).click();
  await expect(password).toHaveValue(/^[a-z]+(-[a-z]+){5}$/);
  // Others may see the screen, so it stays hidden until someone asks to see it.
  await expect(password).toHaveAttribute('type', 'password');
  await expect(page.getByRole('button', { name: 'Copy password' })).toBeVisible();
  const allowed = (type: 'copy' | 'cut' | 'dragstart') =>
    password.evaluate(
      (node, name) => node.dispatchEvent(new Event(name, { bubbles: true, cancelable: true })),
      type,
    );
  for (const type of ['copy', 'cut', 'dragstart'] as const) expect(await allowed(type)).toBe(false);
  await eye.click();
  await expect(password).toHaveAttribute('type', 'text');
  expect(await allowed('copy')).toBe(true);
  await expect(rule('Not a common or repeated password')).toContainText('done');
  await page.getByRole('button', { name: 'Hide password' }).click();
  await expect(password).toHaveAttribute('type', 'password');
});

testWithRoutes('a file that arrives damaged is not kept', async ({ page, other }) => {
  const link = await sendFile(page, textFile('photo.txt', 'pixels'.repeat(1000)));
  await other.goto(link);
  await damageParts(other.context());
  let downloads = 0;
  other.on('download', () => downloads++);
  await other.getByRole('button', OPEN).click();
  await expect(other.getByRole('alert')).toContainText('damaged or was changed');
  expect(downloads).toBe(0);
});
