import { expect, test, type Page } from '@playwright/test';

import { blockAnalytics } from '../analytics-guard';
import { mockBackend } from './helpers';

/**
 * "What's new" after an update (#506). An update is a page load by a browser
 * that last saw an older entry; the list itself is src/lib/whats-new.ts.
 */

test.beforeEach(async ({ page }) => {
  await blockAnalytics(page);
  await mockBackend(page, {});
});

/** The app records the latest entry on every load, shortly after hydration. */
async function waitUntilRecorded(page: Page) {
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('sci:whats-new-seen')))
    .not.toBeNull();
}

/** Pretend this browser last ran a release from long ago, then update it. */
async function update(page: Page) {
  await waitUntilRecorded(page);
  await page.evaluate(() =>
    localStorage.setItem('sci:whats-new-seen', '2000-01-01'),
  );
  await page.reload();
}

test('a first visit is not told what is new', async ({ page }) => {
  await page.goto('/faq');
  await waitUntilRecorded(page);
  await expect(page.getByRole('region', { name: 'What’s new' })).toHaveCount(0);
});

test('changes are shown once after an update and can be dismissed', async ({
  page,
}) => {
  await page.goto('/faq');
  await update(page);

  const panel = page.getByRole('region', { name: 'What’s new' });
  await expect(panel.getByRole('listitem').first()).toBeVisible();
  await panel.getByRole('button', { name: 'Got it' }).click();
  await expect(panel).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(panel).toHaveCount(0);
});

test('the panel follows the chosen language', async ({ page }) => {
  await page.goto('/faq');
  await page.evaluate(() => localStorage.setItem('sci-locale', 'fr'));
  await update(page);
  await expect(page.getByRole('region', { name: 'Nouveautés' })).toBeVisible();
});
