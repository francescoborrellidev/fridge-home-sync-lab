import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { CONFIRMED, open, phone, test } from './helpers.ts';

async function axe(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
}

const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const [width, height] of [
  [360, 740],
  [768, 1000],
  [1440, 900],
] as const) {
  test(`no axe violations or sideways scroll at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    // axe must not sample a colour halfway through a transition.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(phone(page, 'Alex').row('Rolled oats')).toBeVisible();
    await expect(phone(page, 'Alex').status).toHaveText(CONFIRMED);
    await axe(page);
    await page.getByRole('button', { name: 'Reset and stage a conflict' }).click();
    await expect(page.getByText('Conflict staged')).toBeVisible();
    if (width < 768) await page.getByRole('button', { name: 'Sam’s phone' }).click();
    await expect(
      phone(page, 'Sam').root.getByRole('button', { name: 'Keep my version' }),
    ).toBeVisible();
    await axe(page);
    expect(await fits(page)).toBe(true);

    await phone(page, 'Sam').online.uncheck();
    await phone(page, 'Sam').add('A very long item name that should wrap, not push', '12 boxes');
    await axe(page);
    expect(await fits(page)).toBe(true);
  });
}

test('on a narrow screen one phone shows at a time', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await expect(phone(page, 'Alex').root).toBeVisible();
  await expect(page.locator('.phone-sam')).toBeHidden();
  await page.getByRole('button', { name: 'Sam’s phone' }).click();
  await expect(phone(page, 'Sam').root).toBeVisible();
  await expect(page.locator('.phone-alex')).toBeHidden();
});

test('add, edit, cancel and delete with the keyboard', async ({ page }) => {
  await open(page);
  const alex = phone(page, 'Alex');
  const add = alex.root.getByRole('form', { name: 'Add to Alex’s list' });
  await add.getByRole('textbox', { name: 'Item' }).focus();
  await page.keyboard.type('Lemons');
  await page.keyboard.press('Enter');
  await expect(alex.row('Lemons')).toBeVisible();

  const edit = alex.root.getByRole('button', { name: 'Edit Lemons' });
  await edit.focus();
  await page.keyboard.press('Enter');
  await expect(
    alex.root.getByRole('form', { name: 'Edit Lemons' }).getByRole('textbox', { name: 'Item' }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(edit).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(alex.root.getByRole('button', { name: 'Delete Lemons' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(alex.row('Lemons')).toHaveCount(0);
  await expect(add.getByRole('textbox', { name: 'Item' })).toBeFocused();
});

test('respects reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await page.getByRole('button', { name: 'Reset and stage a conflict' }).click();
  await expect(page.locator('.conflict')).toHaveCSS('animation-name', 'none');
});
