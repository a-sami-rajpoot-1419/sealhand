import { randomBytes } from 'node:crypto';
import { stat, writeFile } from 'node:fs/promises';
import { chooseFile, contentOf, expect, nameOf, test, textFile } from './fixtures.ts';

test('a file is locked and unlocked without the network', async ({ page, context }) => {
  const plain = randomBytes(3_000_000);
  await page.goto('/lock');
  await chooseFile(page, { ...textFile('Diary (1).txt', ''), buffer: plain });
  await page.getByLabel('Password', { exact: true }).fill('short');
  await page.getByRole('button', { name: 'Lock and save' }).click();
  await expect(page.getByText('Use at least 8 characters.')).toBeVisible();
  await page.getByLabel('Password', { exact: true }).fill('plum kettle river');

  const requests: string[] = [];
  context.on('request', (request) => {
    if (request.url().includes('/api/')) requests.push(request.url());
  });
  const [locked] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Lock and save' }).click(),
  ]);
  expect(nameOf(locked)).toBe('Diary (1).txt.age');
  await expect(page.getByRole('heading', { name: 'Locked and saved' })).toBeFocused();
  const sealed = await contentOf(locked);
  expect(sealed.subarray(0, 21).toString()).toBe('age-encryption.org/v1');

  await page.getByRole('tab', { name: 'Unlock' }).click();
  await chooseFile(page, { ...textFile('Diary (1).txt.age', ''), buffer: Buffer.from(sealed) });
  await page.getByLabel('Password', { exact: true }).fill('wrong password');
  await page.getByRole('button', { name: 'Unlock and save' }).click();
  await expect(page.getByRole('alert')).toContainText('did not unlock it');
  await page.getByLabel('Password', { exact: true }).fill('plum kettle river');
  const [opened] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Unlock and save' }).click(),
  ]);
  expect(nameOf(opened)).toBe('Diary (1).txt');
  expect((await contentOf(opened)).equals(plain)).toBe(true);
  expect(requests).toEqual([]);
});

test('other files are refused with a reason', async ({ page }) => {
  await page.goto('/lock');
  await page.getByRole('tab', { name: 'Unlock' }).click();
  await chooseFile(page, textFile('notes.txt', 'not locked at all'));
  await page.getByLabel('Password', { exact: true }).fill('anything');
  await page.getByRole('button', { name: 'Unlock and save' }).click();
  await expect(page.getByRole('alert')).toContainText('not a file locked by Sealhand or age');
});

test('a damaged file never looks like a finished download', async ({ page }) => {
  await page.goto('/lock');
  await chooseFile(page, { ...textFile('data.bin', ''), buffer: randomBytes(3_000_000) });
  await page.getByLabel('Password', { exact: true }).fill('plum kettle river');
  const [locked] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Lock and save' }).click(),
  ]);
  const damaged = Buffer.from(await contentOf(locked));
  damaged[2_500_000] = (damaged[2_500_000] ?? 0) ^ 1;

  const failures: Promise<string | null>[] = [];
  page.on('download', (download) => failures.push(download.failure()));
  await page.getByRole('tab', { name: 'Unlock' }).click();
  await chooseFile(page, { ...textFile('data.bin.age', ''), buffer: damaged });
  await page.getByLabel('Password', { exact: true }).fill('plum kettle river');
  await page.getByRole('button', { name: 'Unlock and save' }).click();
  await expect(page.getByRole('alert')).toContainText('damaged or was changed');
  // The browser may drop the download before it is even listed. If it is listed, it has failed.
  expect(await Promise.all(failures)).not.toContain(null);
});

test('a download that takes a while is saved whole', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name.endsWith('-phone'), 'the same engine as on desktop');
  test.slow();
  const size = 600 * 1024 * 1024;
  const source = testInfo.outputPath('video.bin');
  await writeFile(source, Buffer.alloc(size, randomBytes(1024 * 1024)));
  await page.goto('/lock');
  await page.locator('input[type=file]').setInputFiles(source);
  await page.getByLabel('Password', { exact: true }).fill('plum kettle river');
  const [locked] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Lock and save' }).click(),
  ]);
  const saved = await stat(await locked.path());
  await expect(page.getByRole('heading', { name: 'Locked and saved' })).toBeVisible();
  // The format adds 16 bytes to every 64 KB, and a header.
  expect(saved.size).toBeGreaterThan(size + (size / 65_536) * 16);
});
