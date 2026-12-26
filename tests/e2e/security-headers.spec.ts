import { expect, test, type Page } from '@playwright/test';

import { blockAnalytics } from '../analytics-guard';
import {
  CLAIMED_VOUCHER,
  CLINIC,
  FUNDER,
  LOCATED_CLINIC,
  PROVIDER,
} from './fixtures';
import { mockBackend, useMockWallet } from './helpers';

/**
 * Security headers (#73, #508).
 *
 * Two things are checked here, and they are different questions:
 *
 * 1. The policy names exactly the origins the app needs — the indexer API,
 *    Soroban RPC, Horizon, the wallet hosts the SEP-43 kit talks to — and
 *    the companion headers (framing, referrer, permissions) are present on
 *    every route.
 * 2. Normal use produces no violations at all, which is what makes flipping
 *    the policy from report-only to enforcing (CSP_ENFORCE=1 at build time)
 *    safe. The policy ships as report-only by default, so a violation here
 *    is reported by the browser rather than breaking the page — which is
 *    exactly what makes this assertable.
 *
 * An injected third-party script is the threat the policy exists for, so the
 * last test injects one and expects the browser to report it as refused.
 */

declare global {
  interface Window {
    __cspViolations?: { blockedURI: string; effectiveDirective: string }[];
  }
}

/** Records `securitypolicyviolation` events from the first script onwards. */
async function recordViolations(page: Page): Promise<void> {
  await page.addInitScript(`
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      window.__cspViolations.push({
        blockedURI: event.blockedURI,
        effectiveDirective: event.effectiveDirective,
      });
    });
  `);
}

async function violations(
  page: Page,
): Promise<{ blockedURI: string; effectiveDirective: string }[]> {
  return page.evaluate(() => window.__cspViolations ?? []);
}

test.beforeEach(async ({ page }) => {
  await recordViolations(page);
  await blockAnalytics(page);
  await page.route('**tile.openstreetmap.org/**', (route) => route.abort());
  await page.route('**/soroban-testnet.stellar.org/**', (route) =>
    route.abort(),
  );
  await page.route('https://evil.example/**', (route) => route.abort());
  // Wallet icons in the kit's picker.
  await page.route(/creit\.tech|onekey-asset\.com|scopuly\.com/, (route) =>
    route.abort(),
  );
});

test('the policy names only the origins the app needs', async ({ page }) => {
  const response = await page.goto('/');
  const headers = response?.headers() ?? {};
  const csp =
    headers['content-security-policy-report-only'] ??
    headers['content-security-policy'];

  expect(csp, 'a CSP must be sent with the document').toBeTruthy();

  // The read API, Soroban RPC and Horizon: reads, EventSource and every
  // contract write go to one of the three.
  expect(csp).toContain('http://localhost:8080');
  expect(csp).toContain('https://soroban-testnet.stellar.org');
  expect(csp).toContain('https://horizon-testnet.stellar.org');

  // Wallet hosts reachable from the page (extensions are not subject to CSP).
  expect(csp).toContain('https://albedo.link');
  expect(csp).toContain('https://wallet.xbull.app');
  expect(csp).toContain('https://stellar.creit.tech');

  // Map tiles, and the analytics origin the test build enables.
  expect(csp).toContain('https://tile.openstreetmap.org');
  expect(csp).toContain('https://plausible.io');
  expect(csp).toContain('https://anchor.example');
  expect(csp).toContain('https://*.anchor.example');

  // Nothing is open by default; the only wildcard is scoped to the
  // explicitly configured anchor domain and its subdomains.
  // Trusted Types (#147): the DOM sinks that script-src cannot see are
  // covered by the same policy, report-only until CSP_ENFORCE=1.
  expect(csp).toContain("require-trusted-types-for 'script'");
  expect(csp).toContain(
    "trusted-types default sci-healthcare 'allow-duplicates'",
  );

  // Nothing is open by default, and nothing is wildcarded.
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("object-src 'none'");
  expect(csp).toContain("base-uri 'self'");
  expect(csp).toContain("form-action 'self'");
  expect(csp).not.toMatch(/(?:^|[;\s])\*(?=[;\s]|$)/);

  // Nothing inline runs without this response's nonce (#508), and every
  // script in the document carries it.
  expect(csp).not.toContain('unsafe-');
  const nonce = /script-src [^;]*'nonce-([^']+)'/.exec(csp ?? '')?.[1];
  expect(nonce).toBeTruthy();
  const html = (await response?.text()) ?? '';
  const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)([^>]*)>/g)];
  expect(inline.length).toBeGreaterThan(0);
  for (const [, attributes] of inline) {
    expect(attributes).toContain(`nonce="${nonce}"`);
  }

  // Violations are collected by the app itself.
  expect(csp).toContain('report-uri /api/csp-report');
  expect(headers['reporting-endpoints']).toBe('csp="/api/csp-report"');

  // Companion headers.
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(headers['cross-origin-opener-policy']).toBe(
    'same-origin-allow-popups',
  );
  expect(headers['permissions-policy']).toContain('geolocation=()');
});

test('normal use on every route reports no violations', async ({ page }) => {
  await useMockWallet(page, FUNDER);
  await mockBackend(page, {
    provider: CLINIC,
    vouchers: [CLAIMED_VOUCHER('7')],
    voucherById: { 7: CLAIMED_VOUCHER('7') },
  });

  // The routes a person actually walks: directory, clinic detail, own
  // vouchers, one voucher, clinic desk, attest, stats, wallet-facing pages.
  const routes = [
    '/',
    `/clinics/${PROVIDER}`,
    '/my',
    '/vouchers/7',
    '/clinic',
    '/attest',
    '/stats',
    '/attesters',
    '/how-it-works',
    '/faq',
    '/privacy',
    '/settings',
  ];

  for (const route of routes) {
    await page.goto(route);
    await page.waitForLoadState('networkidle');
    expect(await violations(page), `violations on ${route}`).toEqual([]);
  }
});

test('the map, the wallet picker and the voucher image report no violations', async ({
  page,
}) => {
  // Third-party code that writes markup and styles of its own: the parts an
  // enforced policy would break first (#508).
  await mockBackend(page, {
    providers: [LOCATED_CLINIC],
    voucherById: { 7: CLAIMED_VOUCHER('7') },
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Map' }).click();
  await expect(page.locator('.leaflet-control-zoom')).toBeVisible();
  await page.locator('path.leaflet-interactive').first().click({ force: true });
  await expect(page.locator('.leaflet-popup')).toContainText('View clinic');
  expect(await violations(page), 'violations on the map').toEqual([]);

  // The kit injects its own stylesheet; without the nonce it loses every rule.
  await page.goto('/');
  await page.getByRole('button', { name: 'Connect wallet' }).first().click();
  const allWallets = page.getByRole('button', { name: /all wallets/i });
  const picker = page.locator('.stellar-wallets-kit').first();
  await expect(allWallets.or(picker).first()).toBeVisible();
  if (await allWallets.isVisible()) await allWallets.click();
  await expect(picker).toBeVisible();
  expect(
    await page
      .locator('style[data-library]')
      .evaluate((style: HTMLStyleElement) => style.sheet?.cssRules.length ?? 0),
  ).toBeGreaterThan(0);
  expect(await violations(page), 'violations in the picker').toEqual([]);

  await page.goto('/vouchers/7');
  await page.getByRole('button', { name: 'Image', exact: true }).click();
  await expect(page.getByAltText(/Image of voucher #7/)).toBeVisible();
  expect(await violations(page), 'violations on the image').toEqual([]);
});

test('a fresh nonce is issued for every page load', async ({ request }) => {
  const nonces = await Promise.all(
    [1, 2].map(async () => {
      const headers = (await request.get('/')).headers();
      const csp =
        headers['content-security-policy-report-only'] ??
        headers['content-security-policy'];
      return /'nonce-([^']+)'/.exec(csp ?? '')?.[1];
    }),
  );
  expect(nonces[0]).toBeTruthy();
  expect(nonces[0]).not.toBe(nonces[1]);
});

test('an inline script without the nonce is reported', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    const button = document.createElement('button');
    button.setAttribute('onclick', 'void 0');
    button.click();
  });
  await expect
    .poll(async () => (await violations(page)).map((v) => v.effectiveDirective))
    .toContain('script-src-attr');
});

test('the report endpoint accepts violations', async ({ request }) => {
  const response = await request.post('/api/csp-report', {
    headers: { 'content-type': 'application/csp-report' },
    data: JSON.stringify({
      'csp-report': {
        'document-uri': 'https://app.test/my',
        'violated-directive': 'img-src',
        'blocked-uri': 'https://evil.example/a.png',
      },
    }),
  });
  expect(response.status()).toBe(204);
});

test('an injected third-party script is refused', async ({ page }) => {
  await page.goto('/');
  expect(await violations(page)).toEqual([]);

  // Trusted Types is the first line here: the `default` policy (#147)
  // allows this origin and plausible.io only, and its `createScriptURL`
  // throws for anything else — whether the CSP is enforcing or report-only.
  // Without that, script-src would report the load instead.
  const refused = await page.evaluate(() => {
    const script = document.createElement('script');
    try {
      script.src = 'https://evil.example/steal.js';
    } catch (error) {
      return String(error);
    }
    document.head.appendChild(script);
    return null;
  });

  expect(refused).not.toBeNull();
  expect(refused).toMatch(/not allowed|TrustedScriptURL/i);

  // The script never reached the DOM and no CSP report was needed: the
  // policy refused it before the network.
  expect(await violations(page)).toEqual([]);
});
