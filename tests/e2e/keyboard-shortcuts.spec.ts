import { expect, test } from '@playwright/test';

import { blockAnalytics } from '../analytics-guard';

test.beforeEach(async ({ page }) => {
  await blockAnalytics(page);
  await page.goto('/');
});

test('keyboard shortcuts navigate, focus search, and stay out of text inputs', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Search clinics by name or service' });

  // The listener exists only once the page has hydrated, which can be after
  // the load event, so the first key press is retried.
  await expect(async () => {
    await page.keyboard.press('/');
    await expect(search).toBeFocused({ timeout: 250 });
  }).toPass();
  await search.fill('clinic');
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0);

  await search.fill('');
  await search.blur();
  await page.keyboard.press('?');
  const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(help).toBeVisible();
  await expect(help.getByText('Focus clinic search')).toBeVisible();
  await expect(help.getByText('Go to Clinics')).toBeVisible();
  await expect(help.getByText('Go to My vouchers')).toBeVisible();
  await expect(help.getByText('Go to Clinic desk')).toBeVisible();
  await expect(help.getByText('New voucher: find care to fund')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.keyboard.press('g');
  await page.keyboard.press('m');
  await expect(page).toHaveURL(/\/my$/);
  await page.keyboard.press('g');
  await page.keyboard.press('h');
  await expect(page).toHaveURL(/\/$/);

  await page.keyboard.press('n');
  await expect(page).toHaveURL(/\/services$/);
  await page.keyboard.press('g');
  await page.keyboard.press('c');
  await expect(page).toHaveURL(/\/clinic$/);
});
