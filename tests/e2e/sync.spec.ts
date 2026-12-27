import { expect, type Page } from '@playwright/test';
import { CONFIRMED, open, phone, test } from './helpers.ts';

test('a change made offline survives a reload and syncs on reconnect', async ({ page }) => {
  await open(page);
  const alex = phone(page, 'Alex');
  await alex.online.uncheck();
  await alex.add('Basil', '1 pot');
  await expect(alex.row('Basil')).toContainText('on this phone');
  await expect(alex.status).toContainText('saved on this phone only');

  await page.reload();
  await expect(alex.online).not.toBeChecked();
  await expect(alex.row('Basil')).toContainText('on this phone');
  await expect(phone(page, 'Sam').row('Basil')).toHaveCount(0);

  await alex.online.check();
  await expect(alex.row('Basil')).toContainText('on server');
  await expect(alex.status).toHaveText(CONFIRMED);
  await expect(phone(page, 'Sam').row('Basil')).toBeVisible();
});

test('a lost response and a 500 keep the change queued, then apply it once', async ({ page }) => {
  await open(page);
  const alex = phone(page, 'Alex');
  for (const [fault, item, message] of [
    ['lose-response', 'Lemons', 'response was lost'],
    ['server-error', 'Honey', 'answered 500'],
  ] as const) {
    await alex.fault.selectOption(fault);
    await alex.add(item);
    await expect(alex.status).toContainText(message);
    await expect(alex.outbox).toHaveCount(1);
    await expect(alex.row(item)).toContainText('on this phone');
    // The automatic retry clears it.
    await expect(alex.status).toHaveText(CONFIRMED);
    await expect(alex.row(item)).toHaveCount(1);
    await expect(phone(page, 'Sam').row(item)).toHaveCount(1);
  }
});

test('the app closed mid-send sends again on reopening, without duplicating', async ({
  context,
  page,
}) => {
  await open(page);
  const alex = phone(page, 'Alex');
  await alex.fault.selectOption('lose-response');
  await alex.add('Lemons');
  await expect(alex.status).toContainText('response was lost');
  await page.close();

  const reopened = await context.newPage();
  await open(reopened);
  await expect(phone(reopened, 'Alex').status).toHaveText(CONFIRMED);
  await expect(phone(reopened, 'Alex').row('Lemons')).toHaveCount(1);
  await expect(phone(reopened, 'Sam').row('Lemons')).toHaveCount(1);
});

test('two tabs on the same phone share one queue and send each change once', async ({
  context,
  page,
}) => {
  // The server is inside each page: count the requests as they are built.
  await context.addInitScript(() => {
    const Native = window.Request;
    window.Request = class extends Native {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        super(input, init);
        if (this.url.endsWith('/api/mutations')) {
          document.body.dataset['sent'] = String(Number(document.body.dataset['sent'] ?? 0) + 1);
        }
      }
    };
  });
  await open(page);
  const second = await context.newPage();
  await open(second);
  const [one, two] = [phone(page, 'Alex'), phone(second, 'Alex')];

  await one.online.uncheck();
  await expect(two.online).not.toBeChecked();
  await one.add('Lemons');
  await two.add('Honey');
  await expect(one.outbox).toHaveCount(2);
  await expect(two.outbox).toHaveCount(2);

  await two.online.check();
  // While the first tab's queue is going out, ask the other tab to send too.
  await page
    .getByRole('region', { name: 'Alex’s phone' })
    .getByRole('button', { name: 'Sync now' })
    .click();
  for (const tab of [one, two]) {
    await expect(tab.status).toHaveText(CONFIRMED);
    await expect(tab.row('Lemons')).toHaveCount(1);
    await expect(tab.row('Honey')).toHaveCount(1);
  }
  // One request per change, whichever tab sent it.
  expect((await sentBy(page)) + (await sentBy(second))).toBe(2);
});

const sentBy = async (page: Page) =>
  Number((await page.locator('body').getAttribute('data-sent')) ?? 0);

test('the same field changed on both phones asks for a choice and then converges', async ({
  page,
}) => {
  await open(page);
  await page.getByRole('button', { name: 'Reset and stage a conflict' }).click();
  const [alex, sam] = [phone(page, 'Alex'), phone(page, 'Sam')];
  const conflict = sam.root.getByRole('group', {
    name: 'Conflict on Jumbo oats: choose a version',
  });
  await expect(conflict).toContainText('Jumbo oats');
  await expect(conflict).toContainText('Porridge oats');
  await expect(sam.status).toContainText('Needs your choice');

  // It waits for the person, also across a reload.
  await page.reload();
  await conflict.getByRole('button', { name: 'Keep my version' }).click();
  await expect(sam.status).toHaveText(CONFIRMED);
  await expect(sam.row('Jumbo oats')).toContainText('on server');
  await expect(alex.row('Jumbo oats')).toBeVisible();
});

test('editing what the other phone deleted offers to restore it', async ({ page }) => {
  await open(page);
  const [alex, sam] = [phone(page, 'Alex'), phone(page, 'Sam')];
  await sam.online.uncheck();
  await alex.root.getByRole('button', { name: 'Delete Dish soap' }).click();
  await expect(alex.status).toHaveText(CONFIRMED);
  await sam.rename('Dish soap', 'Laundry soap');
  await sam.online.check();

  await sam.root.getByRole('button', { name: 'Restore with my version' }).click();
  await expect(sam.status).toHaveText(CONFIRMED);
  await expect(alex.row('Laundry soap')).toBeVisible();
});

test('text being typed is not replaced when the other phone deletes the item', async ({ page }) => {
  await open(page);
  const [alex, sam] = [phone(page, 'Alex'), phone(page, 'Sam')];
  await sam.root.getByRole('button', { name: 'Edit Dish soap' }).click();
  const edit = sam.root.getByRole('form', { name: 'Edit Dish soap' });
  await edit.getByRole('textbox', { name: 'Item' }).fill('Laundry soap');

  await alex.root.getByRole('button', { name: 'Delete Dish soap' }).click();
  await expect(sam.root.getByRole('alert')).toContainText('was removed while you were editing');
  await expect(edit.getByRole('textbox', { name: 'Item' })).toHaveValue('Laundry soap');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(sam.root.getByRole('button', { name: 'Restore with my version' })).toBeVisible();
});

test('a send that overlaps a reset cannot bring data back', async ({ page }) => {
  await open(page);
  const alex = phone(page, 'Alex');
  await page.getByRole('button', { name: 'Reset demo' }).click();
  // Added while the reset is still waiting for the server.
  await alex.add('Lemons');
  await expect(page.getByText('Demo reset to the sample list.')).toBeVisible();
  // The simulated server lives in the page: give a stray request time to land before reloading.
  await page.waitForTimeout(1000);
  await page.reload();
  await expect(alex.status).toHaveText(CONFIRMED);
  await expect(alex.row('Lemons')).toHaveCount(0);
  await expect(phone(page, 'Sam').row('Lemons')).toHaveCount(0);
});
