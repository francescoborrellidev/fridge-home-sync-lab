import { expect, test as base, type BrowserContext, type Page } from '@playwright/test';

/** Every test fails on a console error or an uncaught exception, in any of its tabs. */
export const test = base.extend<{ consoleErrors: undefined }>({
  consoleErrors: [
    async ({ context }, use) => {
      const errors: string[] = [];
      watch(context, errors);
      await use(undefined);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

export function watch(context: BrowserContext, errors: string[]): void {
  context.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  context.on('weberror', (error) => errors.push(error.error().message));
}

export function phone(page: Page, owner: 'Alex' | 'Sam') {
  const root = page.getByRole('region', { name: `${owner}’s phone` });
  const form = root.getByRole('form', { name: `Add to ${owner}’s list` });
  const list = root.getByRole('list', { name: `${owner}’s shopping list` });
  return {
    root,
    list,
    status: root.locator('.status'),
    outbox: root.locator('.receipt li'),
    online: root.getByRole('switch', { name: 'Online' }),
    fault: root.getByRole('combobox', { name: 'Next send' }),
    row: (name: string) => list.getByRole('listitem').filter({ hasText: name }),
    async add(name: string, quantity = '') {
      await form.getByRole('textbox', { name: 'Item' }).fill(name);
      await form.getByRole('textbox', { name: 'How much' }).fill(quantity);
      await form.getByRole('button', { name: 'Add' }).click();
    },
    async rename(from: string, to: string) {
      await root.getByRole('button', { name: `Edit ${from}` }).click();
      const edit = root.getByRole('form', { name: `Edit ${from}` });
      await edit.getByRole('textbox', { name: 'Item' }).fill(to);
      await edit.getByRole('button', { name: 'Save' }).click();
    },
  };
}

export const CONFIRMED = 'Everything confirmed by the server.';

export async function open(page: Page): Promise<void> {
  await page.goto('/');
  for (const owner of ['Alex', 'Sam'] as const) {
    await expect(phone(page, owner).row('Rolled oats')).toBeVisible();
  }
}
