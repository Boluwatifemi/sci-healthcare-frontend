import { expect, test, type Page } from '@playwright/test';

import { FUNDER, PATIENT_REF } from './fixtures';
import { mockBackend, useMockWallet } from './helpers';

/**
 * Diagnostics page (#500).
 *
 * The acceptance is two promises: the bundle copies in one click, and it
 * carries no secret or patient data. `navigator.clipboard.writeText` is
 * replaced with a recorder so the copied text can be inspected in every
 * browser project (`clipboard-read` is only grantable in Chromium).
 */

async function recordClipboard(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          w.__copied.push(text);
        },
        readText: async () => w.__copied.at(-1) ?? '',
      },
    });
  });
}

async function copiedText(page: Page): Promise<string> {
  return page.evaluate(
    () => (window as unknown as { __copied: string[] }).__copied.at(-1) ?? '',
  );
}

test.beforeEach(async ({ page }) => {
  await useMockWallet(page, FUNDER);
  await mockBackend(page, {});
  await recordClipboard(page);
});

test('copies a support bundle in one click', async ({ page }) => {
  await page.goto('/diagnostics');
  await expect(page.getByRole('heading', { name: 'Diagnostics' })).toBeVisible();

  await page.getByRole('button', { name: 'Copy support bundle' }).click();
  await expect(page.getByText('Support bundle copied.')).toBeVisible();

  const bundle = JSON.parse(await copiedText(page)) as {
    app: { version: string };
    network: { name: string; api: string };
    wallet: { type: string };
    featureFlags: Record<string, boolean>;
    environment: { language: string };
    recentErrors: unknown[];
  };
  expect(bundle.network.name).toBeTruthy();
  expect(bundle.network.api).toBe('http://localhost:8080');
  expect(typeof bundle.app.version).toBe('string');
  expect(bundle.environment.language).toBeTruthy();
  expect(Array.isArray(bundle.recentErrors)).toBe(true);
});

test('contains no wallet address, reference or secret', async ({ page }) => {
  await page.goto('/diagnostics');
  await expect(page.getByRole('heading', { name: 'Diagnostics' })).toBeVisible();

  // The heading is in the server's HTML; the log starts once the app has.
  await expect(
    page.getByRole('button', { name: 'Copy support bundle' }),
  ).toBeEnabled();

  // An error that mentions sensitive material, recorded by the app's own
  // uncaught-error log.
  await page.evaluate(
    ([address, ref]) => {
      setTimeout(() => {
        throw new Error(`signing failed for ${address} ref ${ref}`);
      });
    },
    [FUNDER, PATIENT_REF],
  );
  await page.waitForTimeout(100);
  // Re-open so the preview reads the error log afresh.
  await page.reload();

  await page.getByRole('button', { name: 'Copy support bundle' }).click();
  await expect(page.getByText('Support bundle copied.')).toBeVisible();

  const text = await copiedText(page);
  expect(text).toContain('signing failed for [redacted]');
  expect(text).not.toContain(FUNDER);
  expect(text).not.toContain(PATIENT_REF);
  // The bundle shown on the page is the bundle copied: no address there either.
  await expect(page.getByRole('textbox', { name: 'Support bundle' })).not.toHaveValue(
    new RegExp(FUNDER),
  );
});

test('is linked from the footer', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('navigation', { name: 'Footer navigation' })
    .getByRole('link', { name: 'Diagnostics' })
    .click();
  await expect(page).toHaveURL(/\/diagnostics$/);
});
