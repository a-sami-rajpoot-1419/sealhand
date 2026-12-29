import { readFile } from 'node:fs/promises';
import {
  type BrowserContext,
  type Download,
  expect,
  type Locator,
  type Page,
  test as base,
} from '@playwright/test';
import { emailedCode, newEmail } from '../stack/mail.ts';

export const PASSWORD = 'copper lantern orbit';

const byte = (): number => Math.floor(Math.random() * 256);

/** Every visitor gets a network address of their own, so tests do not share rate limits. */
const newVisitor = (): Record<string, string> => ({
  'cf-connecting-ip': `10.${byte()}.${byte()}.${byte()}`,
});

interface Fixtures {
  /** Problems the page wrote to the console. Checked after every test. */
  problems: string[];
  /** A second person, on another device. */
  other: Page;
}

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires this form
  extraHTTPHeaders: async ({}, use) => {
    await use(newVisitor());
  },
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      await watch(page, problems);
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
  other: async ({ browser, problems, contextOptions, serviceWorkers }, use) => {
    const context = await browser.newContext({
      ...contextOptions,
      serviceWorkers,
      extraHTTPHeaders: newVisitor(),
    });
    const page = await context.newPage();
    await watch(page, problems);
    await use(page);
    await context.close();
  },
});

/**
 * For tests that change or block an answer on its way. In WebKit, requests of a page with a service
 * worker go around Playwright's `route`, so these run without one, like a private window in Firefox.
 */
export const testWithRoutes = test.extend({ serviceWorkers: 'block' });

async function watch(page: Page, problems: string[]): Promise<void> {
  // A blocked attempt to use eval appears nowhere else.
  await page.addInitScript(() => {
    addEventListener('securitypolicyviolation', ({ violatedDirective, blockedURI }) => {
      // eslint-disable-next-line no-console -- how the page tells the test
      console.error(`Blocked by the content policy: ${violatedDirective} ${blockedURI}`);
    });
  });
  // Browsers log every refused request themselves. Those are part of what is being tested. Firefox
  // also reports a download that we ended on purpose because the file was damaged, and WebKit reports
  // a request that ended because the person went to another page.
  const expected =
    /Failed to load resource|status of|download-worker\.js|account\/active due to access control/;
  const note = (text: string): void => {
    if (!expected.test(text)) problems.push(text);
  };
  page.on('pageerror', (error) => {
    note(error.message);
  });
  page.on('console', (message) => {
    if (message.type() === 'error') note(message.text());
  });
}

export const textFile = (name: string, text: string) => ({
  name,
  mimeType: 'text/plain',
  buffer: Buffer.from(text),
});

export async function contentOf(download: Download): Promise<Buffer> {
  return readFile(await download.path());
}

/** Some WebKit builds for Linux suggest "_" for every space, whatever the page asks for. */
export const nameOf = (download: Download): string =>
  download.suggestedFilename().replaceAll('_', ' ');

export async function chooseFile(
  page: Page,
  file: ReturnType<typeof textFile> | string,
): Promise<void> {
  const input = page.locator('input[type=file]');
  // Playwright would also put a file into a disabled input, which a person cannot.
  await expect(input).toBeEnabled();
  await input.setInputFiles(file);
}

/** Changes one bit near the end of every part of a file on its way here. */
export async function damageParts(context: BrowserContext): Promise<void> {
  await context.route('**/parts/*', async (route) => {
    const response = await route.fetch();
    const body = await response.body();
    body[body.length - 20] = (body[body.length - 20] ?? 0) ^ 1;
    await route.fulfill({ response, body });
  });
}

/** Sends a file from the home page and returns its link. */
export async function sendFile(
  page: Page,
  file: ReturnType<typeof textFile>,
  password?: string,
): Promise<string> {
  await page.goto('/');
  await chooseFile(page, file);
  if (password) {
    await page.getByLabel('Add a password').click();
    await page.getByLabel('Password', { exact: true }).fill(password);
  }
  await page.getByRole('button', { name: 'Seal and get link' }).click();
  await expect(page.getByRole('heading', { name: 'Sealed and ready' })).toBeFocused();
  return page.getByLabel('Send this link').inputValue();
}

export async function askForCode(page: Page, email: string): Promise<void> {
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeFocused();
}

export async function confirmEmail(page: Page, email: string): Promise<void> {
  await askForCode(page, email);
  await page.getByLabel('8-digit code').fill(await emailedCode(email));
  await page.getByRole('button', { name: 'Continue' }).click();
}

export async function takeRecoveryKey(page: Page): Promise<string> {
  await expect(page.getByRole('heading', { name: 'Save your recovery key' })).toBeFocused();
  const key = await page.getByTestId('recovery-key').innerText();
  const saved = page.getByLabel(/I have saved it/);
  // Going on without keeping it must not be possible.
  await expect(saved).toBeDisabled();
  const saving = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save as a file' }).click();
  expect((await contentOf(await saving)).toString()).toContain(key.replaceAll(/\s/g, ''));
  await saved.check();
  await page.getByRole('button', { name: 'Continue' }).click();
  return key;
}

export async function fillNewAccount(page: Page): Promise<void> {
  await page.getByLabel('First name').fill('Ana');
  await page.getByLabel('Last name').fill('Khan');
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
}

export const accountTab = (page: Page, name: string): Locator =>
  page.getByRole('navigation', { name: 'Account' }).getByRole('link', { name, exact: true });

export async function unlock(page: Page): Promise<void> {
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Unlock' }).click();
}

export async function signUp(page: Page): Promise<{ email: string; recoveryKey: string }> {
  const email = newEmail();
  await page.goto('/sign-up');
  await confirmEmail(page, email);
  await fillNewAccount(page);
  await page.getByRole('button', { name: 'Create account' }).click();
  const recoveryKey = await takeRecoveryKey(page);
  await expect(page.getByRole('heading', { name: 'Hello, Ana.' })).toBeVisible();
  return { email, recoveryKey };
}

export async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

export { expect };
