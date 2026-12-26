import { expect, test } from '@playwright/test';

import { E2E_CONTRACTS } from './contracts';
import { CLINIC, FUNDER } from './fixtures';
import { mockBackend, mockInvokes, useMockWallet } from './helpers';

/**
 * Funder recurring funding setup flow (#561).
 *
 * Creates a plan with a configurable amount, interval and recipient criteria,
 * keeps it across a reload, funds a due run through the mock wallet and
 * manages pause/resume/delete. No testnet or real wallet is used.
 */

test.beforeEach(async ({ page }) => {
  await useMockWallet(page, FUNDER);
  await mockBackend(page, { provider: CLINIC });
});

test('sets up a recurring plan, persists it and funds a due run', async ({
  page,
}) => {
  await page.goto('/recurring');
  await expect(
    page.getByRole('heading', { name: 'Recurring funding' }),
  ).toBeVisible();

  await page.getByLabel('Clinic (recipient criteria)').selectOption(
    CLINIC.address,
  );
  await page.getByRole('checkbox', { name: /Outpatient consult/ }).check();
  await page.getByPlaceholder('e.g. clinic card number').fill('CARD-123');
  await page.getByPlaceholder('stays on this device').fill('s'.repeat(32));
  await page.getByLabel('Amount per voucher (USDC)').fill('12.5');
  await page.getByLabel('Repeat interval').selectOption('14');
  await page.getByLabel('Voucher validity (days)').fill('21');
  await page.getByRole('button', { name: 'Create recurring plan' }).click();

  await expect(page.getByText('Recurring funding plan created.')).toBeVisible();
  const plan = page.getByRole('region', {
    name: 'Recurring plan for Ikeja General Clinic',
  });
  await expect(plan).toBeVisible();
  await expect(plan).toContainText('$12.50');
  await expect(plan).toContainText('Every 2 weeks');
  await expect(plan).toContainText('Outpatient consult');
  await expect(plan).toContainText('Due now');

  // The plan and its opaque patient reference survive a page reload.
  await page.reload();
  await expect(plan).toBeVisible();
  await expect(plan.getByRole('button', { name: 'Fund due now' })).toBeVisible();

  await plan.getByRole('button', { name: 'Fund due now' }).click();
  await expect(
    page.getByText('Funded 1 voucher for Ikeja General Clinic.'),
  ).toBeVisible();
  expect(await mockInvokes(page)).toContainEqual({
    kind: 'invoke',
    contractId: E2E_CONTRACTS.voucher,
    method: 'create_voucher',
  });
  await expect(plan).toContainText('1 · last');

  await plan.getByRole('button', { name: 'Pause' }).click();
  await expect(plan).toContainText('Paused');
  await plan.getByRole('button', { name: 'Resume' }).click();
  await expect(plan).not.toContainText('Paused');

  await plan.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('No recurring plans yet')).toBeVisible();
});

test('validates configurable amount, interval and recipient criteria', async ({
  page,
}) => {
  await page.goto('/recurring');

  await page.getByRole('button', { name: 'Create recurring plan' }).click();
  await expect(page.locator('#plan-clinic-error')).toBeVisible();

  await page.getByLabel('Clinic (recipient criteria)').selectOption(
    CLINIC.address,
  );
  await page.getByRole('checkbox', { name: /Outpatient consult/ }).check();
  await page.getByPlaceholder('e.g. clinic card number').fill('CARD-123');
  await page.getByPlaceholder('stays on this device').fill('s'.repeat(32));
  await page.getByLabel('Amount per voucher (USDC)').fill('0');
  await page.getByLabel('Repeat interval').selectOption('custom');
  await page.getByLabel('Custom interval (days)').fill('0');
  await page.getByRole('button', { name: 'Create recurring plan' }).click();

  await expect(page.getByText('Enter an amount greater than zero.')).toBeVisible();
  await expect(
    page.getByText('Enter a whole number of days from 1 to 365.'),
  ).toBeVisible();
  await expect(page.getByText('No recurring plans yet')).toBeVisible();

  // A custom interval is accepted once it is valid.
  await page.getByLabel('Amount per voucher (USDC)').fill('4');
  await page.getByLabel('Custom interval (days)').fill('10');
  await page.getByRole('button', { name: 'Create recurring plan' }).click();
  const plan = page.getByRole('region', {
    name: 'Recurring plan for Ikeja General Clinic',
  });
  await expect(plan).toBeVisible();
  await expect(plan).toContainText('Every 10 days');
});
