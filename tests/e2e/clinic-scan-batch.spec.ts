import { expect, test } from '@playwright/test';

import { blockAnalytics } from '../analytics-guard';
import { CLINIC, FUNDED_VOUCHER, PROVIDER } from './fixtures';
import { mockBackend, useMockWallet } from './helpers';

/**
 * The clinic desk scanner without a camera: typing a code completes the same
 * flow as scanning it (#490), and batch mode queues vouchers for review (#491).
 */
const CODE = '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d';

test.beforeEach(async ({ page }) => {
  await blockAnalytics(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', { value: undefined });
  });
  await useMockWallet(page, PROVIDER);
  const vouchers = [FUNDED_VOUCHER('21'), FUNDED_VOUCHER('22')];
  await mockBackend(page, {
    provider: CLINIC,
    vouchers,
    voucherById: Object.fromEntries(vouchers.map((v) => [v.id, v])),
  });
  await page.goto('/clinic');
  await page.getByRole('button', { name: /Scan voucher QR/ }).click();
});

test('a typed voucher and presence code open the voucher', async ({ page }) => {
  const voucher = page.getByLabel('Or enter voucher number manually');
  const code = page.getByLabel(/^Presence code/);
  await voucher.fill('21');
  await code.fill(CODE.slice(1));
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.locator('#manual-entry-error')).toContainText(
    '32 characters',
  );

  await code.fill(CODE);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page).toHaveURL(/\/vouchers\/21$/);
  // The code is the patient's secret: it must not reach browser storage.
  expect(
    await page.evaluate(() =>
      JSON.stringify([{ ...sessionStorage }, { ...localStorage }]),
    ),
  ).not.toContain(CODE);
});

test('batch mode queues vouchers and reviews them with their actions', async ({
  page,
}) => {
  // A small phone: the dialog must scroll, or "Review" is out of reach.
  await page.setViewportSize({ width: 360, height: 560 });
  await page.getByRole('checkbox', { name: /Batch scan/ }).check();
  for (const id of ['21', '22']) {
    await page.getByLabel('Or enter voucher number manually').fill(id);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByText(`Added #${id} to the batch.`)).toBeVisible();
  }
  await page.getByRole('button', { name: 'Review 2 scanned vouchers' }).click();

  const heading = page.getByRole('heading', { name: 'Scanned vouchers (2)' });
  await expect(heading).toBeFocused();
  const review = page.getByRole('region', { name: 'Scanned vouchers (2)' });
  await expect(review.getByRole('button', { name: /claim|seen/i })).toHaveCount(
    2,
  );

  // The batch is still there after leaving the desk.
  await page.reload();
  await expect(heading).toBeVisible();
  await page.getByRole('button', { name: 'Remove #21 from the batch' }).click();
  await expect(
    page.getByRole('heading', { name: 'Scanned vouchers (1)' }),
  ).toBeVisible();
});
