import { expect, test, type Page } from '@playwright/test';

import { CLINIC, FUNDER } from './fixtures';
import { mockBackend, mockInvokes, useMockWallet } from './helpers';

/**
 * Returning to the last screen after a reload or relaunch (#499).
 *
 * The installed app always opens at `/`. A relaunch should bring the user
 * back to the screen they were on — and a transaction that was in flight
 * when the app closed must not be sent again.
 *
 * `display-mode: standalone` cannot be emulated directly, so `matchMedia`
 * is wrapped to answer it the way an installed app would.
 */

async function runAsInstalledApp(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query: string) => {
      if (query.includes('display-mode: standalone')) {
        return {
          matches: true,
          media: query,
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        } as MediaQueryList;
      }
      return original(query);
    };
  });
}

/**
 * Stores a last-screen record from a same-origin document that is not the
 * app (robots.txt), so no app page is open to record over it on unload.
 */
async function plantLastScreen(
  page: Page,
  screen: { path: string; savedAt: number; txPending: boolean },
): Promise<void> {
  await page.goto('/robots.txt');
  await page.evaluate((value) => {
    localStorage.setItem('sci:last-screen', JSON.stringify(value));
  }, screen);
}

test.beforeEach(async ({ page }) => {
  await useMockWallet(page, FUNDER);
  await mockBackend(page, { providers: [CLINIC], provider: CLINIC });
});

test('a relaunch of the installed app returns to the last screen', async ({
  page,
}) => {
  await runAsInstalledApp(page);
  await page.goto('/stats');
  await expect(page).toHaveURL(/\/stats$/);
  // The app is not closed before it has started and noted the screen.
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('sci:last-screen')))
    .toContain('"/stats"');

  // The launcher opens the start URL.
  await page.goto('/');

  await expect(page).toHaveURL(/\/stats$/);
  await expect(page.getByText('Back where you left off')).toBeVisible();
});

test('opening / in a browser tab stays on /', async ({ page }) => {
  await page.goto('/stats');
  await expect(page).toHaveURL(/\/stats$/);

  await page.goto('/');
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/$/);

  // Reloading the directory keeps the directory: it is now the last screen.
  await page.reload();
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/$/);
});

test('view filters survive, action parameters do not', async ({ page }) => {
  await runAsInstalledApp(page);
  await plantLastScreen(page, {
    path: '/services?q=consult&amount=999&xdr=AAAA',
    savedAt: Date.now(),
    txPending: false,
  });

  await page.goto('/');
  await expect(page).toHaveURL(/\/services\?q=consult/);
  expect(page.url()).not.toMatch(/amount|xdr/);
});

test('an interrupted transaction is reported, never replayed', async ({
  page,
}) => {
  await runAsInstalledApp(page);
  // What the app records when it is closed mid-signature on a clinic page.
  await plantLastScreen(page, {
    path: `/clinics/${CLINIC.address}`,
    savedAt: Date.now(),
    txPending: true,
  });

  await page.goto('/');

  await expect(page).toHaveURL(new RegExp(`/clinics/${CLINIC.address}$`));
  await expect(page.getByText(/It was not sent again/)).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'View wallet history' }),
  ).toHaveAttribute('href', '/my/transactions');
  await page.waitForTimeout(500);
  expect(await mockInvokes(page)).toEqual([]);

  // Told once: the next launch returns to the screen without repeating it.
  await page.goto('/');
  await expect(page).toHaveURL(new RegExp(`/clinics/${CLINIC.address}$`));
  await expect(page.getByText(/It was not sent again/)).toHaveCount(0);
});

test('a stale screen is ignored', async ({ page }) => {
  await runAsInstalledApp(page);
  await plantLastScreen(page, {
    path: '/stats',
    savedAt: Date.now() - 31 * 60 * 1000,
    txPending: false,
  });

  await page.goto('/');
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/$/);
});
