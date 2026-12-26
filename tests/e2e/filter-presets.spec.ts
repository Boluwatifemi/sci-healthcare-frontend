import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import { blockAnalytics } from '../analytics-guard';
import { CLINIC, FUNDED_VOUCHER, FUNDER, UNLOCATED_CLINIC } from './fixtures';
import { hydrated, mockBackend, useMockWallet } from './helpers';

/**
 * Named filter presets (#515): saved on this device, applied in one click on a
 * later visit, and exported or cleared with the rest of the saved shortcuts.
 */
test.beforeEach(async ({ page }) => {
  await blockAnalytics(page);
});

test('a directory preset survives a new visit, applies, exports and clears', async ({
  page,
}) => {
  await mockBackend(page, { providers: [CLINIC, UNLOCATED_CLINIC] });
  await page.goto('/');
  const search = page.getByLabel('Search clinics by name or service');
  await hydrated(search);
  await search.fill(UNLOCATED_CLINIC.name);
  await page.getByRole('button', { name: 'Save these filters' }).click();
  await page.getByLabel('Name for these filters').fill('Second clinic');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved “Second clinic”.')).toBeVisible();

  // A new visit starts unfiltered, with the preset waiting.
  await page.goto('/');
  await expect(page.getByText(CLINIC.name).first()).toBeVisible();
  const preset = page.getByRole('button', {
    name: 'Second clinic',
    exact: true,
  });
  await expect(preset).toHaveAttribute('aria-pressed', 'false');
  await preset.click();
  await expect(page).toHaveURL(/[?&]q=/);
  await expect(page.getByText('Showing 1 of 2 clinics')).toBeVisible();
  await expect(preset).toHaveAttribute('aria-pressed', 'true');

  await page.goto('/privacy');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export shortcuts' }).click();
  const file = JSON.parse(
    readFileSync(await (await download).path(), 'utf8'),
  ) as { filterPresets: { directory: { name: string }[] } };
  expect(file.filterPresets.directory[0]?.name).toBe('Second clinic');

  await page.getByRole('button', { name: 'Clear shortcuts' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Clear shortcuts' })
    .click();
  await expect(page.getByText('Saved shortcuts cleared.')).toBeVisible();
  await page.goto('/');
  await expect(page.getByText(CLINIC.name).first()).toBeVisible();
  await expect(preset).toHaveCount(0);
});

test('a funder re-applies a saved status and sort on /my', async ({ page }) => {
  await useMockWallet(page, FUNDER);
  await mockBackend(page, {
    providers: [CLINIC],
    vouchers: [FUNDED_VOUCHER('401'), FUNDED_VOUCHER('402')],
  });
  await page.goto('/my');
  const status = page.getByRole('combobox', { name: 'Status' });
  const sort = page.getByRole('combobox', { name: 'Sort by' });
  await status.selectOption('Funded');
  await sort.selectOption('amount-desc');
  await page.getByRole('button', { name: 'Save these filters' }).click();
  await page.getByLabel('Name for these filters').fill('Biggest open');
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  await page.goto('/my');
  await expect(sort).toHaveValue('date-desc');
  await page.getByRole('button', { name: 'Biggest open', exact: true }).click();
  await expect(sort).toHaveValue('amount-desc');
  await expect(status).toHaveValue('Funded');
});
