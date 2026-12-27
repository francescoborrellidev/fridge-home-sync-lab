import { expect } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { CONFIRMED, open, phone, test } from './helpers.ts';
import type { Page } from '@playwright/test';

// These edit dist/sw.js or depend on it.
test.describe.configure({ mode: 'serial' });

const installed = (page: Page) =>
  page.waitForFunction(() => navigator.serviceWorker.controller !== null);

test('reopens with no network and keeps working', async ({ context, page }) => {
  await open(page);
  await installed(page);
  await context.setOffline(true);
  await page.close();

  const reopened = await context.newPage();
  await open(reopened);
  const alex = phone(reopened, 'Alex');
  await alex.add('Lemons');
  await expect(alex.row('Lemons')).toBeVisible();
  await expect(reopened.locator('body')).toHaveCSS('margin', '0px');
});

test('installable: manifest and icons resolve', async ({ page, request }) => {
  await page.goto('/');
  const manifest = (await (await request.get('/manifest.webmanifest')).json()) as {
    icons: { src: string; sizes: string }[];
  };
  expect(manifest.icons.map((icon) => icon.sizes)).toContain('512x512');
  for (const icon of manifest.icons) {
    const response = await request.get(icon.src);
    expect(response.headers()['content-type']).toBe('image/png');
  }
});

test('offers a new version and drops the old cache only when accepted', async ({
  context,
  page,
}) => {
  await open(page);
  await installed(page);
  const cacheNames = () => page.evaluate(() => caches.keys());
  const [current] = await cacheNames();
  const second = await context.newPage();
  await open(second);
  await installed(second);

  // Stand in for a new deploy: same files, new version of the worker.
  const original = await readFile('dist/sw.js', 'utf8');
  try {
    await writeFile(
      'dist/sw.js',
      original.replace(/sync-lab-shell-\w+/, 'sync-lab-shell-nextdeploy'),
    );
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
    const update = page.getByRole('button', { name: 'Update and reload' });
    await expect(update).toBeVisible();
    const secondUpdate = second.getByRole('button', { name: 'Update and reload' });
    await expect(secondUpdate).toBeVisible();
    expect(await cacheNames()).toContain(current);

    await Promise.all([page.waitForEvent('load'), update.click()]);
    await expect.poll(cacheNames).toEqual(['sync-lab-shell-nextdeploy']);
    await expect(phone(page, 'Alex').status).toHaveText(CONFIRMED);

    // The other tab was offered the same update, which has already taken over.
    await Promise.all([second.waitForEvent('load'), secondUpdate.click()]);
    await expect(phone(second, 'Alex').status).toHaveText(CONFIRMED);
  } finally {
    await writeFile('dist/sw.js', original);
  }
});
