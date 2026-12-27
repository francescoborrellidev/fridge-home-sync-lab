// Regressions found in review that only show in a real browser.
import { expect } from '@playwright/test';
import { CONFIRMED, open, phone, test } from './helpers.ts';

test('nothing is sent while a phone is offline, however long', async ({ page }) => {
  await open(page);
  const [alex, sam] = [phone(page, 'Alex'), phone(page, 'Sam')];
  await alex.online.uncheck();
  await alex.add('Basil');
  // Longer than one polling cycle.
  await page.waitForTimeout(4000);
  await expect(alex.row('Basil')).toContainText('on this phone');
  await expect(sam.row('Basil')).toHaveCount(0);
});

test('switching offline stops a queue that is being sent', async ({ page }) => {
  await open(page);
  const alex = phone(page, 'Alex');
  await alex.online.uncheck();
  for (const name of ['One', 'Two', 'Three', 'Four', 'Five', 'Six']) await alex.add(name);
  await alex.online.check();
  await page.waitForTimeout(400);
  await alex.online.uncheck();
  await expect(alex.status).toContainText('saved on this phone only');
  const left = await alex.outbox.count();
  expect(left).toBeGreaterThan(0);
  await page.waitForTimeout(1500);
  await expect(alex.outbox).toHaveCount(left);
});

for (const [name, fire] of [
  ['the connection returning', () => window.dispatchEvent(new Event('online'))],
  ['the page coming to the front', () => document.dispatchEvent(new Event('visibilitychange'))],
] as const) {
  test(`${name} retries at once, without waiting for the backoff`, async ({ page }) => {
    await page.clock.install();
    await open(page);
    const alex = phone(page, 'Alex');
    await alex.fault.selectOption('server-error');
    await alex.add('Lemons');
    await expect(alex.status).toContainText('answered 500');
    // From here on timers only move when the test says so.
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 50));
    await page.evaluate(fire);
    // Under a second of page time: the two-second backoff cannot have run out.
    for (let step = 0; step < 8; step++) {
      await page.clock.runFor(100);
      await page.waitForTimeout(50);
    }
    await expect(alex.status).toHaveText(CONFIRMED, { timeout: 1000 });
  });
}

test('before the first answer the list is loading, not empty or confirmed', async ({ page }) => {
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000);
  await page.goto('/');
  const alex = phone(page, 'Alex');
  await expect(alex.status).toContainText('Loading the list');
  await expect(alex.root).not.toContainText('Nothing to buy');
  await expect(alex.status).not.toContainText('confirmed');
});

test('a conflict arriving does not throw away keyboard focus', async ({ page }) => {
  await open(page);
  const [alex, sam] = [phone(page, 'Alex'), phone(page, 'Sam')];
  await sam.online.uncheck();
  await sam.rename('Rolled oats', 'Jumbo oats');
  await alex.rename('Rolled oats', 'Porridge oats');
  await expect(alex.row('Porridge oats')).toContainText('on server');
  // Alex's own form hands focus back to its button; let that happen before moving on.
  await expect(alex.root.getByRole('button', { name: 'Edit Porridge oats' })).toBeFocused();

  const edit = sam.root.getByRole('button', { name: 'Edit Jumbo oats' });
  await edit.focus();
  // Flip the switch without moving focus to it.
  await sam.online.evaluate((input: HTMLInputElement) => input.click());
  await expect(
    sam.root.getByRole('group', { name: 'Conflict on Jumbo oats: choose a version' }),
  ).toBeVisible();
  await expect(edit).toBeFocused();
  await expect(edit).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Enter');
  await expect(sam.root.getByRole('form', { name: 'Edit Jumbo oats' })).toHaveCount(0);
});

test('a change the server rejects can be discarded, and blocks nothing else', async ({ page }) => {
  await open(page);
  const alex = phone(page, 'Alex');
  // The form cannot produce an invalid change, so plant one as an out-of-step client would.
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        const request = indexedDB.open('sync-lab:alex');
        request.onsuccess = () => {
          const transaction = request.result.transaction('box', 'readwrite');
          const store = transaction.objectStore('box');
          const read = store.get('value');
          read.onsuccess = () => {
            const state = read.result as { outbox: unknown[] };
            const after = { name: 'x'.repeat(61), quantity: '', done: false };
            const mutation = { id: 'bad-1', itemId: 'bad', baseVersion: 0, before: null, after };
            state.outbox.push({ mutation });
            store.put(state, 'value');
          };
          transaction.oncomplete = () => done();
        };
      }),
  );
  await alex.add('Lemons');
  await expect(alex.row('Lemons')).toContainText('on server');
  await expect(alex.status).toContainText('Needs your choice');
  await alex.root.getByRole('button', { name: 'Discard my changes to this item' }).click();
  await expect(alex.status).toHaveText(CONFIRMED);
});
