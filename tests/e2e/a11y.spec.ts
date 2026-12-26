import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

import { blockAnalytics } from '../analytics-guard';
import { E2E_CONTRACTS } from './contracts';
import { CLINIC } from './fixtures';
import { mockBackend, useMockWallet } from './helpers';

/**
 * Automated accessibility checks in the end-to-end tests (#307).
 *
 * Every user-facing route in `src/app` is scanned in both light and dark
 * themes. Any WCAG 2.1 A/AA or best-practice violation fails the run. No axe
 * rule is disabled anywhere in this file.
 *
 * The theme is forced via `localStorage` (the `sci-theme` key the layout
 * init script reads before first paint), so each page is checked under
 * both palettes.
 */

const ROUTES = [
  '/',
  '/clinic',
  '/clinics',
  '/attest',
  '/attesters',
  '/faq',
  '/how-it-works',
  '/my',
  '/recurring',
  '/my/transactions',
  '/my/print',
  '/admin',
  '/governance',
  '/sponsor',
  '/privacy',
  '/services',
  '/settings',
  '/stats',
  '/status',
  '/not-found',
  // Dynamic routes exercised with fixture data so every route in src/app
  // is covered.
  `/clinics/${CLINIC.address}`,
  '/services/101',
  '/vouchers/1',
];

const THEMES: Array<{ name: string; value: 'light' | 'dark' }> = [
  { name: 'light', value: 'light' },
  { name: 'dark', value: 'dark' },
];

// A button fading between its disabled and enabled colours has neither
// palette's contrast, so scan the page without transitions.
test.use({ reducedMotion: 'reduce' });

test.beforeEach(async ({ page }) => {
  await blockAnalytics(page);
  await useMockWallet(page, CLINIC.address);
  await mockBackend(page, {
    provider: CLINIC,
    vouchers: [],
    services: [],
  });
});

for (const route of ROUTES) {
  for (const theme of THEMES) {
    test(`${route} — ${theme.name} theme has no serious or critical a11y violations (#307)`, async ({
      page,
    }) => {
      // Force the theme before navigating so the layout init script applies
      // it before first paint (no flash, no hydration mismatch).
      await page.addInitScript((t) => {
        window.localStorage.setItem('sci-theme', t);
      }, theme.value);

      // Any other wallet is sent home, and the console would go unscanned.
      if (route === '/admin') {
        await useMockWallet(page, CLINIC.address, 0, {
          [`${E2E_CONTRACTS.registry}:get_admin`]: CLINIC.address,
          [`${E2E_CONTRACTS.voucher}:get_config`]: { admin: CLINIC.address },
        });
      }

      await page.goto(route);

      // Wait for the hydration boundary: the main landmark should be present
      // before we scan, otherwise axe sees an empty page.
      await page.getByRole('main').waitFor({ state: 'visible' });
      // The heading replaces the loading skeleton, and the title can stream in
      // after the body: scan the finished page, not a moment of its loading.
      await page.getByRole('heading', { level: 1 }).first().waitFor();
      await expect(page).toHaveTitle(/\S/);

      // Wait for the theme to be applied so axe scans the correct palette.
      // The theme-init script sets data-theme from localStorage before paint;
      // this wait guards against a hydration flash in slower CI runners.
      await page.waitForFunction(
        (t) => document.documentElement.dataset.theme === t,
        theme.value,
      );

      const results = await new AxeBuilder({ page })
        .options({
          runOnly: {
            type: 'tag',
            values: [
              'wcag2a',
              'wcag2aa',
              'wcag21a',
              'wcag21aa',
              'section508',
              'best-practice',
            ],
          },
        })
        .analyze();

      if (results.violations.length > 0) {
        const details = results.violations
          .map(
            (v) =>
              `  • ${v.id} (${String(v.impact)}): ${v.description} — ${v.nodes.length} node(s)\n` +
              v.nodes
                .slice(0, 5)
                .map((n) => {
                  const node = n as { html?: string; target?: string[] };
                  return `    - ${node.html ?? node.target?.join(', ') ?? 'unknown'}`;
                })
                .join('\n'),
          )
          .join('\n');
        throw new Error(
          `${results.violations.length} accessibility violation(s) on ${route} (${theme.name}):\n${details}`,
        );
      }
      expect(results.violations).toHaveLength(0);
    });
  }
}
