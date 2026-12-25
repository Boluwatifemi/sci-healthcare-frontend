import { expect, test, type Page } from '@playwright/test';

import { CLINIC, FUNDER } from './fixtures';
import { mockBackend, useMockWallet } from './helpers';

/**
 * Scroll position on back and forward navigation (#498).
 *
 * A directory long enough to scroll: the reader goes deep into it, opens a
 * clinic, and comes back. They should land where they were, not at the top.
 */

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** A syntactically valid, unique G-address per index. */
function address(i: number): string {
  return `G${'A'.repeat(53)}${BASE32[Math.floor(i / 32)]}${BASE32[i % 32]}`;
}

const CLINICS = Array.from({ length: 40 }, (_, i) => ({
  ...CLINIC,
  address: address(i),
  name: `Directory Clinic ${String(i + 1).padStart(2, '0')}`,
}));

async function scrollY(page: Page): Promise<number> {
  return page.evaluate(() => Math.round(window.scrollY));
}

test.beforeEach(async ({ page }) => {
  await useMockWallet(page, FUNDER);
  await mockBackend(page, { providers: CLINICS });
  await page.setViewportSize({ width: 1024, height: 600 });
});

test('Back returns the reader to their place in the list', async ({ page }) => {
  await page.goto('/');
  const card = page.getByRole('heading', { name: 'Directory Clinic 31' });
  await card.scrollIntoViewIfNeeded();
  // Positions are recorded once per animation frame.
  await page.waitForTimeout(250);
  const before = await scrollY(page);
  expect(before).toBeGreaterThan(600);

  await card.click();
  await expect(page).toHaveURL(new RegExp(`/clinics/${CLINICS[30]!.address}`));

  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(card).toBeVisible();
  await expect
    .poll(() => scrollY(page), { timeout: 5_000 })
    .toBeGreaterThanOrEqual(before - 40);
  expect(await scrollY(page)).toBeLessThanOrEqual(before + 40);
});

test('Forward returns to the place on the next screen too', async ({ page }) => {
  await page.goto('/');
  const card = page.getByRole('heading', { name: 'Directory Clinic 31' });
  await card.scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  const listY = await scrollY(page);

  await card.click();
  await expect(page).toHaveURL(/\/clinics\//);
  await page.goBack();
  await expect
    .poll(() => scrollY(page), { timeout: 5_000 })
    .toBeGreaterThanOrEqual(listY - 40);

  await page.goForward();
  await expect(page).toHaveURL(/\/clinics\//);
  await page.goBack();
  await expect
    .poll(() => scrollY(page), { timeout: 5_000 })
    .toBeGreaterThanOrEqual(listY - 40);
});

test('the reader scrolling during the restore wins', async ({ page }) => {
  await page.goto('/');
  const card = page.getByRole('heading', { name: 'Directory Clinic 31' });
  await card.scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);

  await card.click();
  await expect(page).toHaveURL(/\/clinics\//);
  await page.goBack();
  // The clinic's own page has the same heading; the search box is only here.
  await expect(page.getByRole('searchbox')).toBeAttached();
  await expect(card).toBeVisible();

  // Taking over: whatever restoration was doing, the reader's own scroll
  // is where the page stays. (A dispatched wheel event plus a scroll, so it
  // runs the same in mobile WebKit, which has no mouse wheel.)
  await page.evaluate(() => {
    window.dispatchEvent(new WheelEvent('wheel', { deltaY: -1000 }));
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await page.waitForTimeout(500);
  expect(await scrollY(page)).toBe(0);
});
