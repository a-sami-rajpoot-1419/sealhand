import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { chooseFile, expect, sendFile, signUp, test, textFile } from './fixtures.ts';

/** A narrow phone (the smallest width WCAG names), a phone on its side, tablets, a laptop, a monitor. */
const SCREENS = [
  { width: 740, height: 360 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  // Last, because the checks below then run at this size.
  { width: 320, height: 640 },
];

/** Looks for what makes a page awkward at one size, and names the elements at fault. */
const layoutFaults = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const faults: string[] = [];
    if (document.documentElement.scrollWidth > width) faults.push('the page scrolls sideways');
    for (const element of document.querySelectorAll('body *')) {
      const box = element.getBoundingClientRect();
      // Text for screen readers only is one pixel large, on purpose. Our switches keep an invisible
      // checkbox beside them, for forms.
      const seen = element.checkVisibility({ opacityProperty: true });
      if (box.width <= 1 || box.height <= 1 || !seen) continue;
      const name = `${element.tagName.toLowerCase()} "${element.textContent.trim().slice(0, 40)}"`;
      if (box.right > width + 1 || box.left < -1) faults.push(`${name} is cut off`);
      // iPhones zoom into a field with smaller text, and do not zoom back out.
      const typed = element.matches(
        'textarea, select, input:not([type=checkbox], [type=radio], [type=file])',
      );
      if (typed && width < 768 && parseFloat(getComputedStyle(element).fontSize) < 16) {
        faults.push(`${name} has text below 16 pixels`);
      }
    }
    return faults;
  });

async function check(page: Page): Promise<void> {
  for (const size of SCREENS) {
    await page.setViewportSize(size);
    expect(await layoutFaults(page), `${page.url()} at ${size.width} pixels`).toEqual([]);
  }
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

const PUBLIC = [
  '/',
  '/lock',
  '/receipts',
  '/without-sealhand',
  '/about',
  '/report',
  '/help',
  '/help/payment-details',
  '/benchmarks',
  '/legal',
  '/legal/privacy',
  '/sign-up',
  '/sign-in',
  '/recover',
  '/no-such-page',
];
for (const path of PUBLIC) {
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
  await chooseFile(page, textFile(long, 'x'));
  await page.getByLabel('Add a password').click();
  await check(page);
  await page.getByLabel('Password', { exact: true }).fill('plum kettle');
  await page.getByRole('button', { name: 'Seal and get link' }).click();
  await expect(page.getByRole('heading', { name: 'Sealed and ready' })).toBeVisible();
  await check(page);
  const link = await page.getByLabel('Send this link').inputValue();
  await other.goto(link);
  await expect(other.getByRole('button', { name: 'Open it' })).toBeVisible();
  await other.getByText('Report this file').click();
  await check(other);
  await other.getByLabel('Password from the sender').fill('plum kettle');
  await other.getByRole('button', { name: 'Open it' }).click();
  await expect(other.getByRole('heading', { name: 'Opened and saved' })).toBeVisible();
  await check(other);
  await page.getByRole('link', { name: 'My files' }).click();
  await expect(page.getByRole('heading', { name: long })).toBeVisible();
  await check(page);
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Delete account' }).click();
  await check(page);
});

test('sending and opening a text is accessible', async ({ page, other }) => {
  // Checks three screens in two colour schemes.
  test.slow();
  await page.goto('/');
  await page.getByRole('tab', { name: 'Text' }).click();
  await page.getByLabel('Your text').fill(`${'W'.repeat(400)}\n${'line\n'.repeat(40)}`);
  await check(page);
  await page.getByRole('button', { name: 'Seal and get link' }).click();
  await other.goto(await page.getByLabel('Send this link').inputValue());
  await other.getByRole('button', { name: 'Open it' }).click();
  await expect(other.getByTestId('opened-text')).toBeVisible();
  await check(other);
  await expect(page.getByRole('heading', { name: 'It was opened', exact: true })).toBeVisible();
  await check(page);
});

test('inbox pages are accessible', async ({ page, other }) => {
  test.slow();
  await signUp(page);
  await page.getByRole('link', { name: 'Inbox', exact: true }).click();
  await page.getByRole('button', { name: 'Make my inbox link' }).click();
  await other.goto(await page.getByLabel('Your inbox link').inputValue());
  await chooseFile(other, textFile(`${'a-very-long-file-name-'.repeat(6)}.txt`, 'x'));
  await other.getByLabel('Your name (optional)').fill('A'.repeat(80));
  await other.getByLabel('Message (optional)').fill('W'.repeat(200));
  await check(other);
  await other.getByRole('button', { name: 'Seal and send' }).click();
  await expect(other.getByRole('heading', { name: 'Delivered' })).toBeVisible();
  await check(other);
  await page.getByRole('button', { name: 'Check for new files' }).click();
  await page.getByRole('button', { name: /^Open and save/ }).click();
  await page.getByText('Keep a locked copy that works without us').click();
  await check(page);
});

test('payment and receipt pages are accessible', async ({ page, other }) => {
  test.slow();
  await signUp(page);
  await page.getByRole('link', { name: 'Send payment details' }).click();
  await page.getByRole('button', { name: 'Seal and get link' }).click();
  await expect(page.getByLabel('Name on the account')).toBeFocused();
  await check(page);
  await page.getByLabel('Name on the account').fill('Harbour Joinery Ltd');
  await page.getByLabel('IBAN', { exact: true }).fill('DE89370400440532013000');
  await page.getByRole('button', { name: 'Seal and get link' }).click();
  await expect(page.getByRole('heading', { name: 'Sealed and ready' })).toBeVisible();
  await check(page);
  await other.goto(await page.getByLabel('Send this link').inputValue());
  await other.getByRole('button', { name: /^Open/ }).click();
  await expect(other.getByRole('button', { name: 'All six words match' })).toBeVisible();
  await check(other);
  await other.getByRole('button', { name: 'All six words match' }).click();
  await expect(other.getByLabel('IBAN', { exact: true })).toBeVisible();
  await expect(other.getByText(/The sender now has a signed receipt/)).toBeVisible();
  await check(other);
  await page.getByRole('link', { name: 'My files' }).click();
  await page.getByRole('button', { name: /^Six words for/ }).click();
  await check(page);
  await page.getByRole('button', { name: /^Receipts for/ }).click();
  await expect(page.getByRole('button', { name: 'Save receipt' })).toBeVisible();
  await check(page);
});

test('a file can be opened with only a keyboard', async ({ page, other }) => {
  const link = await sendFile(page, textFile('note.txt', 'hello'));
  await other.goto(link);
  const open = other.getByRole('button', { name: 'Open it' });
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
