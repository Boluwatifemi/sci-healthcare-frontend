import { readFile } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import { blockAnalytics } from '../analytics-guard';
import { CLINIC, FUNDED_VOUCHER } from './fixtures';
import { mockBackend } from './helpers';

/**
 * A voucher as an image (#507). What the picture says is pinned by
 * src/lib/voucher-image.test.ts; this covers drawing it in a real browser.
 */

test.beforeEach(async ({ page }) => {
  await blockAnalytics(page);
  await mockBackend(page, {
    provider: CLINIC,
    voucherById: { 7: FUNDED_VOUCHER('7') },
  });
});

test('previews the voucher and saves it as a PNG without any request', async ({
  page,
}) => {
  await page.goto('/vouchers/7');
  await page.waitForLoadState('networkidle');

  // Link prefetches and contract reads belong to the page and can land late.
  const background = /[?&]_rsc=|^https:\/\/soroban-testnet\.stellar\.org\/|^blob:/;
  const requests: string[] = [];
  page.on('request', (request) => {
    if (!background.test(request.url())) requests.push(request.url());
  });

  await page.getByRole('button', { name: 'Image', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Voucher #7 as an image' });
  await expect(dialog.getByAltText(/Image of voucher #7/)).toBeVisible();

  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Save image' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('voucher-7.png');

  const bytes = await readFile(await file.path());
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  // Width and height from the PNG header: portrait, with the text below the QR.
  expect(bytes.readUInt32BE(16)).toBe(1080);
  expect(bytes.readUInt32BE(20)).toBeGreaterThan(1080);
  expect(requests).toEqual([]);
});

test('warns that the presence code is not in the image', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('sci-presence-secret:7', 'deadbeef'),
  );
  await page.goto('/vouchers/7');
  await page.getByRole('button', { name: 'Image', exact: true }).click();
  await expect(
    page.getByRole('dialog').getByText('patient presence code'),
  ).toBeVisible();
});

test('the dialog is in the chosen language', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sci-locale', 'fr'));
  await page.goto('/vouchers/7');
  await page.getByRole('button', { name: 'Image', exact: true }).click();
  await expect(
    page.getByRole('dialog', { name: 'Bon #7 en image' }),
  ).toBeVisible();
});
