import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, sendFile, signUp, test, textFile } from './fixtures.ts';

async function check(page: Page): Promise<void> {
  // The smallest width WCAG expects a page to work at without scrolling sideways.
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    // WebKit reports the change a moment later than the others.
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();
    const found = violations.map(({ id, nodes }) => `${id}: ${nodes.map((n) => n.html).join()}`);
    expect(found, `${page.url()} in ${colorScheme}`).toEqual([]);
  }
}

for (const path of ['/', '/lock', '/sign-up', '/sign-in', '/recover', '/no-such-page']) {
  test(`${path} is accessible`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page).toHaveTitle(/Sealhand/);
    await check(page);
  });
}

test('sending, opening and account pages are accessible', async ({ page, other }) => {
  // Checks seven screens in two colour schemes.
  test.slow();
  await signUp(page);
  const long = `${'a-very-long-file-name-'.repeat(6)}.txt`;
  await page.getByRole('link', { name: 'Send a file' }).click();
  await page.locator('input[type=file]').setInputFiles(textFile(long, 'x'));
  await page.getByLabel('Add a password').click();
  await check(page);
  await page.getByLabel('Password', { exact: true }).fill('plum kettle');
  await page.getByRole('button', { name: 'Seal and get link' }).click();
  await expect(page.getByRole('heading', { name: 'Sealed and ready' })).toBeVisible();
  await check(page);
  const link = await page.getByLabel('Send this link').inputValue();
  await other.goto(link);
  await expect(other.getByRole('button', { name: 'Open and save the file' })).toBeVisible();
  await check(other);
  await other.getByLabel('Password from the sender').fill('plum kettle');
  await other.getByRole('button', { name: 'Open and save the file' }).click();
  await expect(other.getByRole('heading', { name: 'Opened and saved' })).toBeVisible();
  await check(other);
  await page.getByRole('link', { name: 'My files' }).click();
  await expect(page.getByRole('heading', { name: long })).toBeVisible();
  await check(page);
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Delete account' }).click();
  await check(page);
});

test('a file can be opened with only a keyboard', async ({ page, other }) => {
  const link = await sendFile(page, textFile('note.txt', 'hello'));
  await other.goto(link);
  const open = other.getByRole('button', { name: 'Open and save the file' });
  await expect(open).toBeVisible();
  for (let presses = 0; presses < 20; presses++) {
    if (await open.evaluate((node) => node === document.activeElement)) break;
    await other.keyboard.press('Tab');
  }
  await expect(open).toBeFocused();
  const outline = await open.evaluate((node) => getComputedStyle(node).outlineStyle);
  expect(outline, 'focus is visible').not.toBe('none');
  await other.keyboard.press('Enter');
  await expect(other.getByRole('heading', { name: 'Opened and saved' })).toBeFocused();
});
