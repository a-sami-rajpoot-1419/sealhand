import { accountTab, expect, signUp, test, testWithRoutes } from './fixtures.ts';

/** Reads the finished file, as a search engine or a visitor without scripts would. */
const titleOf = (html: string): string => /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '';
const metaOf = (html: string, name: string): string =>
  new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`).exec(html)?.[1] ?? '';

test.describe('files served', () => {
  test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile, 'same files');

  test('every listed page is complete without scripts', async ({ request }) => {
    const sitemap = await (await request.get('/sitemap.xml')).text();
    const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url = '']) => new URL(url));
    expect(urls.length).toBeGreaterThan(20);
    const seen = new Set<string>();
    for (const { pathname, href } of urls) {
      const response = await request.get(pathname, { maxRedirects: 0 });
      expect(response.status(), pathname).toBe(200);
      const html = await response.text();
      const [title, description] = [titleOf(html), metaOf(html, 'description')];
      expect(title, pathname).toContain('Sealhand');
      expect(description.length, `${pathname}: ${description}`).toBeGreaterThan(50);
      expect(description.length, `${pathname}: ${description}`).toBeLessThan(175);
      for (const text of [title, description]) {
        expect(seen, `${pathname} repeats "${text}"`).not.toContain(text);
        seen.add(text);
      }
      expect(html, pathname).toContain(`<link rel="canonical" href="${href}"`);
      expect(html.match(/<h1/g), pathname).toHaveLength(1);
      expect(html, pathname).not.toContain('noindex');
      expect(response.headers()['x-robots-tag'], pathname).toBeUndefined();
      const data = /<script type="application\/ld\+json">(.*?)<\/script>/.exec(html)?.[1] ?? '';
      expect(JSON.parse(data), pathname).toMatchObject({ '@context': 'https://schema.org' });
    }
  });

  test('every link on them leads somewhere', async ({ request }) => {
    const todo = ['/'];
    const done = new Set<string>();
    for (let path = todo.pop(); path !== undefined; path = todo.pop()) {
      if (done.has(path)) continue;
      done.add(path);
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      const html = await response.text();
      for (const [, next = ''] of html.matchAll(/<a [^>]*href="(\/[^"#]*)/g)) todo.push(next);
    }
    expect(done.size).toBeGreaterThan(20);
  });

  test('private addresses are empty pages that stay out of search engines', async ({ request }) => {
    const id = 'A'.repeat(22);
    for (const path of [
      `/s/${id}`,
      `/to/${id}`,
      '/account',
      '/account/inbox',
      '/review',
      '/account-deleted',
    ]) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(200);
      expect(response.headers()['x-robots-tag'], path).toBe('noindex');
      const html = await response.text();
      expect(html, path).toContain('<div id="root"></div>');
      expect(html, path).toContain('content="noindex"');
    }
  });

  test('an unknown address is a real "not found"', async ({ request }) => {
    for (const path of ['/no-such-page', '/help/no-such-article', '/legal/none', '/assets/x.js']) {
      expect((await request.get(path)).status(), path).toBe(404);
    }
  });

  test('assistants get the same texts, and only the home page proves the owner', async ({
    request,
  }) => {
    for (const path of ['/llms.txt', '/llms-full.txt']) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      expect(response.headers()['content-type'], path).toBe('text/plain; charset=utf-8');
      expect(response.headers()['x-robots-tag'], path).toBe('noindex');
      expect(await response.text(), path).toMatch(/^# Sealhand\n/);
    }
    const proof = 'name="google-site-verification"';
    expect(await (await request.get('/')).text()).toContain(proof);
    expect(await (await request.get('/help')).text()).not.toContain(proof);
  });

  test('icons, the shared picture and the contact for researchers exist', async ({ request }) => {
    for (const [path, type] of [
      ['/icon.svg', 'image/svg+xml'],
      ['/apple-touch-icon.png', 'image/png'],
      ['/social.png', 'image/png'],
      ['/favicon.ico', 'image/'],
      ['/robots.txt', 'text/plain'],
      ['/.well-known/security.txt', 'text/plain'],
    ] as const) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      expect(response.headers()['content-type'], path).toContain(type);
    }
  });
});

test('every page below home has a way back', async ({ page }) => {
  for (const [path, parent] of [
    ['/lock', 'Home'],
    ['/benchmarks', 'Home'],
    ['/about', 'Home'],
    ['/receipts', 'Home'],
    ['/without-sealhand', 'Home'],
    ['/sign-in', 'Home'],
    ['/help', 'Home'],
    ['/legal', 'Home'],
    ['/report', 'Help'],
    ['/help/limits', 'Help'],
    ['/legal/privacy', 'Legal'],
  ] as const) {
    await page.goto(path);
    const back = page.getByRole('main').getByRole('link', { name: parent, exact: true }).first();
    await expect(back, path).toBeVisible();
    await back.click();
    await expect(page, path).toHaveURL(
      parent === 'Home' ? /:\d+\/$/ : new RegExp(`/${parent}$`, 'i'),
    );
  }
});

test('a finished page is taken over without being drawn again', async ({ page }) => {
  await page.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => {
      const heading = document.querySelector('h1');
      if (heading) heading.dataset.first = 'yes';
    });
  });
  for (const path of ['/', '/help/limits', '/legal/privacy', '/sign-in']) {
    await page.goto(path);
    // Scripts are in charge once this button works.
    const button = page.getByRole('button', { name: /^Use (dark|light) colours$/ });
    const before = await button.getAttribute('aria-label');
    await expect(async () => {
      await button.click();
      expect(await button.getAttribute('aria-label')).not.toBe(before);
    }).toPass();
    await expect(page.locator('h1')).toHaveAttribute('data-first', 'yes');
  }
});

testWithRoutes('the chosen colours are there before the page is drawn', async ({ page }) => {
  await page.goto('/help');
  await page.evaluate(() => {
    localStorage.setItem('theme', 'dark');
  });
  // Without the main script, only the small one in the head can have done this.
  await page.route('**/assets/*.js', (route) => route.abort());
  await page.emulateMedia({ colorScheme: 'light' });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('heading', { name: 'Help', level: 1 })).toBeVisible();
});

test('someone with an account sees that on every page', async ({ page }) => {
  await signUp(page);
  await page.goto('/help/limits');
  // The page was loaded afresh, so the name is locked again.
  await page.getByRole('button', { name: 'My account' }).click();
  await expect(page.getByRole('link', { name: 'Sent files' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in' })).toHaveCount(0);
});

testWithRoutes('new terms are shown until they are accepted', async ({ page }) => {
  let pending = ['terms'];
  await page.route('**/api/account/legal', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { pending } });
    const response = await route.fetch();
    if (response.ok()) pending = [];
    return route.fulfill({ response });
  });
  await signUp(page);
  const notice = page.getByRole('region', { name: 'Our rules have changed' });
  await expect(notice.getByRole('link', { name: 'Terms of service' })).toBeVisible();
  await notice.getByRole('button', { name: 'I agree' }).click();
  await expect(notice).toHaveCount(0);
  await accountTab(page, 'Settings').click();
  await expect(notice).toHaveCount(0);
});

testWithRoutes('nothing typed is lost while the page is still loading', async ({ page }) => {
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/assets/index-*.js', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/sign-in', { waitUntil: 'commit' });
  const email = page.getByLabel('Email');
  await expect(email).toBeVisible();
  await expect(email).toBeDisabled();
  release();
  await email.fill('someone@example.test');
  await expect(email).toHaveValue('someone@example.test');
});

testWithRoutes(
  'a finished page says so when its code cannot be loaded',
  async ({ page, problems }) => {
    // Everything but the first script, as after a dropped connection.
    await page.route('**/assets/sign-in-*.js', (route) => route.abort());
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { name: 'This page stopped working.' })).toBeVisible();
    problems.length = 0;
  },
);
