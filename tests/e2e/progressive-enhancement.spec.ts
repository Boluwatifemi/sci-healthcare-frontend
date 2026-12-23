import { expect, test, type Page } from '@playwright/test';

import { CLINIC, FUNDER, LOCATED_CLINIC, PROVIDER } from './fixtures';
import {
  hydrated,
  mockBackend,
  mockSubmissions,
  useMockWallet,
} from './helpers';

/**
 * What is left when JavaScript, a download or a browser feature is missing
 * (#511). The rule under test: the reader always gets either the content or a
 * sentence about what happened, never a blank or a silently dead page.
 *
 * The full list of what degrades and how is in docs/resilience.md.
 */

const CHUNKS = /\/_next\/static\/chunks\/.*\.js/;

/** Every app script requested from now on fails, as on a dropped connection. */
async function breakDownloads(page: Page): Promise<void> {
  await page.route(CHUNKS, (route) => route.abort());
}

function header(page: Page) {
  return page.getByRole('banner');
}

/** Playwright's text selectors skip `<noscript>`, so this goes by element. */
async function expectNoScriptMessage(page: Page, text: string): Promise<void> {
  const message = page.locator('noscript > div');
  await expect(message).toBeVisible();
  await expect(message).toContainText(text);
}

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  for (const [path, heading] of [
    ['/', 'Pay for care, not for promises'],
    ['/how-it-works', 'How SCI Healthcare Works'],
    ['/faq', 'Frequently Asked Questions'],
    ['/privacy', 'Privacy Architecture'],
    ['/services', 'Find care by service'],
  ] as const) {
    test(`${path} is readable and says what is missing`, async ({ page }) => {
      await page.goto(path);
      await expect(
        page.getByRole('heading', { level: 1, name: heading }),
      ).toBeVisible();
      await expectNoScriptMessage(page, 'JavaScript is turned off');
    });
  }

  test('links still lead to the pages the message names', async ({ page }) => {
    await page.goto('/');
    const footer = page.getByRole('navigation', { name: 'Footer navigation' });
    for (const [name, url] of [
      ['How it works', /\/how-it-works$/],
      ['FAQ', /\/faq$/],
      ['Privacy', /\/privacy$/],
    ] as const) {
      await footer.getByRole('link', { name }).click();
      await expect(page).toHaveURL(url);
    }
  });

  test.describe('in French', () => {
    test.use({ locale: 'fr-FR' });
    test('the message follows the browser language', async ({ page }) => {
      await page.goto('/');
      await expectNoScriptMessage(page, 'JavaScript est désactivé');
    });
  });
});

test.describe('when a download fails', () => {
  test.beforeEach(async ({ page }) => {
    await mockBackend(page, { providers: [LOCATED_CLINIC] });
  });

  test('a page that cannot start says so and keeps its content', async ({
    page,
  }) => {
    await breakDownloads(page);
    await page.goto('/');

    const alert = page
      .getByRole('alert')
      .filter({ hasText: 'The app did not start' });
    await expect(alert).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Pay for care, not for promises' }),
    ).toBeVisible();

    // The connection is back; the link needs no script to reload the page.
    await page.unroute(CHUNKS);
    await alert.getByRole('link', { name: 'Reload the page' }).click();
    await hydrated(
      header(page).getByRole('button', { name: 'Connect wallet' }),
    );
    await expect(alert).toBeHidden();
  });

  test('a healthy page never shows the message', async ({ page }) => {
    await page.clock.install();
    await page.goto('/');
    await hydrated(
      header(page).getByRole('button', { name: 'Connect wallet' }),
    );
    await page.clock.fastForward(30_000);
    await expect(page.locator('#boot-fallback')).toBeHidden();
  });

  test('a page opened from a link explains itself and reloads', async ({
    page,
  }) => {
    await page.goto('/how-it-works');
    const link = page
      .getByRole('navigation', { name: 'Footer navigation' })
      .getByRole('link', { name: 'Stats' });
    await hydrated(link);
    await breakDownloads(page);
    await link.click();

    await expect(
      page.getByRole('heading', {
        name: 'This page did not finish downloading',
      }),
    ).toBeVisible();

    await page.unroute(CHUNKS);
    await page.getByRole('button', { name: 'Reload the page' }).click();
    await expect(
      page.getByRole('heading', { name: 'Protocol statistics' }),
    ).toBeVisible();
  });

  test('the map fails on its own and leaves the directory', async ({
    page,
  }) => {
    await page.goto('/');
    const map = page.getByRole('button', { name: 'Map' });
    await hydrated(map);
    await breakDownloads(page);
    await map.click();

    await expect(
      page.getByText('The map could not be downloaded.'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'List' }).click();
    await expect(page.getByText(LOCATED_CLINIC.name).first()).toBeVisible();
  });

  test('the scanner fails on its own and leaves the clinic desk', async ({
    page,
  }) => {
    await useMockWallet(page, PROVIDER);
    await page.goto('/clinic');
    const scan = page.getByRole('button', { name: /scan/i }).first();
    await scan.waitFor();
    await breakDownloads(page);
    await scan.click();

    await expect(
      page.getByText('The scanner could not be downloaded.'),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Clinic desk' }),
    ).toBeVisible();
  });

  test('the wallet can be connected once the connection is back', async ({
    page,
  }) => {
    await page.goto('/');
    const connect = header(page).getByRole('button', {
      name: 'Connect wallet',
    });
    await hydrated(connect);
    await breakDownloads(page);
    await connect.click();
    await expect(
      page.getByText('Part of the app could not be downloaded.'),
    ).toBeVisible();

    // No reload: a failed download of the wallet kit must not be remembered.
    await page.unroute(CHUNKS);
    await connect.click();
    await expect(
      page.getByText('Connect Wallet', { exact: true }),
    ).toBeVisible();
  });
});

test.describe('when the browser lacks a feature', () => {
  test('no Web Crypto: funding stops with a reason and signs nothing', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Crypto.prototype, 'subtle', { value: undefined });
    });
    await useMockWallet(page, FUNDER);
    await mockBackend(page, { provider: CLINIC });
    await page.goto(`/clinics/${CLINIC.address}`);
    await page.getByPlaceholder('e.g. clinic card number').fill('CARD-123');
    await page.getByPlaceholder('stays on this device').fill('s'.repeat(32));
    await page.getByRole('button', { name: 'Fund voucher' }).click();
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();

    await expect(
      page.getByText(/This browser cannot protect patient details/).first(),
    ).toBeVisible();
    expect(await mockSubmissions(page)).toEqual([]);
  });

  test('blocked storage: pages still load and work', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('Access is denied', 'SecurityError');
        },
      });
    });
    await mockBackend(page, { provider: CLINIC });
    await page.goto('/');
    await page.getByPlaceholder('Search clinic name or service').fill('Ikeja');
    await page.getByRole('link', { name: CLINIC.name }).first().click();
    await expect(page.getByText('Fund care')).toBeVisible();
  });

  test('no IntersectionObserver: the map loads at once', async ({ page }) => {
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, 'IntersectionObserver');
    });
    await page.route('https://tile.openstreetmap.org/**', (route) =>
      route.abort(),
    );
    await mockBackend(page, { providers: [LOCATED_CLINIC] });
    await page.goto('/');
    const map = page.getByRole('button', { name: 'Map' });
    await hydrated(map);
    await map.click();
    await expect(page.locator('.leaflet-container')).toBeVisible();
  });

  test('no clipboard: copying says it did not work', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'clipboard', {
        value: undefined,
      });
    });
    await mockBackend(page, { provider: CLINIC });
    await page.goto(`/clinics/${CLINIC.address}`);
    await page.getByRole('button', { name: 'Copy clinic address' }).click();
    await expect(page.getByText('Could not copy clinic address')).toBeVisible();
  });
});
