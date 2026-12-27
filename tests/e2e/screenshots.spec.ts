// Writes the images used in the README. Runs with the other tests, so they match the current UI.
import { expect } from '@playwright/test';
import { CONFIRMED, open, phone, test } from './helpers.ts';

test.use({ viewport: { width: 1180, height: 860 } });
test.skip(!process.env['SCREENSHOTS'], 'run with SCREENSHOTS=1 to refresh docs/*.png');

test('list, offline and conflict', async ({ page }) => {
  await open(page);
  const [alex, sam] = [phone(page, 'Alex'), phone(page, 'Sam')];
  await expect(sam.status).toHaveText(CONFIRMED);
  const shot = (name: string) =>
    page.screenshot({ path: `docs/${name}.png`, fullPage: true, animations: 'disabled' });
  await shot('list');

  await alex.online.uncheck();
  await alex.add('Basil', '1 pot');
  await alex.rename('Cherry tomatoes', 'Plum tomatoes');
  // click, not check: the box turns once the change is stored on the phone.
  await alex.root.getByRole('checkbox', { name: 'Dish soap' }).click();
  await expect(alex.outbox).toHaveCount(3);
  await shot('offline');

  await page.getByRole('button', { name: 'Reset and stage a conflict' }).click();
  await expect(page.getByText('Conflict staged')).toBeVisible();
  await expect(sam.status).toContainText('Needs your choice');
  await shot('conflict');
});
