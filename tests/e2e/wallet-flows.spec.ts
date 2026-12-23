import { expect, test, type Page } from '@playwright/test';

import {
  CLAIMED_VOUCHER,
  CLINIC,
  FUNDED_VOUCHER,
  FUNDER,
  PATIENT_IDENTIFIER,
  PATIENT_KEY,
  PROVIDER,
} from './fixtures';
import { mockBackend, mockSubmissions, useMockRpc } from './helpers';
import {
  chooseExtension,
  connectExtension,
  installMockExtension,
  setWallet,
  signatureRequests,
} from './mock-extension';

/**
 * The wallet, end to end (#510): connect, sign, refuse and never answer,
 * across funding, claiming and disputing.
 *
 * The wallet kit is real here and talks to a mock extension; only the network
 * behind it is mocked. Each flow asserts two things the user cares about:
 * what the screen says, and whether anything was submitted.
 */

const DECLINED = 'You declined the request in your wallet. Nothing was sent.';
const NO_ANSWER = /Your wallet did not answer in time, so nothing was sent/;
const UNCONFIRMED = /did not confirm within 45s.*check the explorer/;
/** Longer than the signing deadline (WALLET_SIGN_TIMEOUT_MS, 3 minutes). */
const PAST_DEADLINE_MS = 181_000;

type Flow = {
  name: string;
  wallet: string;
  /** Opens the page with the wallet connected and the form filled in. */
  prepare: (page: Page) => Promise<void>;
  /** Presses the button that asks the wallet to sign. */
  submit: (page: Page) => Promise<void>;
  method: string;
  success: string;
  backend: Parameters<typeof mockBackend>[1];
};

const FLOWS: Flow[] = [
  {
    name: 'funding',
    wallet: FUNDER,
    method: 'create_voucher',
    success: 'Voucher funded.',
    backend: { provider: CLINIC },
    prepare: async (page) => {
      await page.goto(`/clinics/${CLINIC.address}`);
      await connectExtension(page);
      await page.getByPlaceholder('e.g. clinic card number').fill('CARD-123');
      await page.getByPlaceholder('stays on this device').fill('s'.repeat(32));
      await page.getByRole('button', { name: 'Fund voucher' }).click();
    },
    submit: (page) =>
      page.getByRole('button', { name: 'Confirm', exact: true }).click(),
  },
  {
    name: 'claiming',
    wallet: PROVIDER,
    method: 'claim',
    success: 'Done.',
    backend: {
      provider: CLINIC,
      vouchers: [FUNDED_VOUCHER('21')],
      voucherConverges: { status: 'Claimed' },
    },
    prepare: async (page) => {
      await page.goto('/clinic');
      await connectExtension(page);
      await page.getByRole('button', { name: 'Verify patient' }).click();
      await page.getByLabel('Patient reference').fill(PATIENT_IDENTIFIER);
      await page.getByLabel('Patient secret key').fill(PATIENT_KEY);
      await page.getByRole('button', { name: 'Check patient' }).click();
      await expect(page.getByText('Match.')).toBeVisible();
    },
    submit: (page) =>
      page.getByRole('button', { name: 'Mark patient seen' }).click(),
  },
  {
    name: 'disputing',
    wallet: FUNDER,
    method: 'dispute',
    success: 'Done.',
    backend: {
      vouchers: [CLAIMED_VOUCHER('23')],
      voucherConverges: { status: 'Disputed' },
    },
    prepare: async (page) => {
      await page.goto('/my');
      await connectExtension(page);
      // The page is still growing as balances load, so a tap can miss.
      const reason = page.getByLabel('What went wrong?');
      await expect(async () => {
        await page.getByRole('button', { name: 'Dispute' }).click();
        await expect(reason).toBeVisible({ timeout: 1_000 });
      }).toPass();
      await reason.selectOption({ label: 'A different service was provided' });
    },
    submit: (page) =>
      page
        .getByRole('dialog')
        .getByRole('button', { name: 'Open dispute' })
        .click(),
  },
];

test.describe('connecting', () => {
  test.beforeEach(async ({ page }) => {
    await useMockRpc(page);
    await mockBackend(page, { provider: CLINIC });
  });

  test('connects through the wallet kit and comes back after a reload', async ({
    page,
  }) => {
    await installMockExtension(page, FUNDER);
    await page.goto('/');
    await connectExtension(page);

    await page.locator('#wallet-menu-button').click();
    await expect(page.getByRole('menu').getByText(FUNDER)).toBeVisible();

    await page.reload();
    await expect(page.locator('#wallet-menu-button')).toBeVisible();
  });

  test('a refused connection is explained and can be retried', async ({
    page,
  }) => {
    await installMockExtension(page, FUNDER, { connect: 'reject' });
    await page.goto('/');
    await chooseExtension(page);

    const alert = page
      .getByRole('alert')
      .filter({ hasText: 'Your wallet declined the connection' });
    await expect(alert).toBeVisible();
    await expect(page.locator('#wallet-menu-button')).toHaveCount(0);

    await setWallet(page, { connect: 'approve' });
    await connectExtension(page);
    await expect(alert).toHaveCount(0);
  });

  test('a wallet that never answers can be abandoned', async ({ page }) => {
    await installMockExtension(page, FUNDER, { connect: 'ignore' });
    await page.goto('/');
    await chooseExtension(page);
    await expect(
      page.getByRole('button', { name: 'Connecting…' }),
    ).toBeVisible();

    // The kit's dialog stays open behind the wallet's own popup; closing it
    // gives up on the request. Closing is not an error, so nothing is said.
    const dialog = page.locator('.stellar-wallets-kit');
    await dialog.locator('header').getByRole('button').last().click();
    await expect(
      page.getByRole('button', { name: 'Connect wallet' }),
    ).toBeEnabled();
    await expect(page.getByText('Your wallet declined')).toHaveCount(0);
  });
});

for (const flow of FLOWS) {
  test.describe(flow.name, () => {
    test.beforeEach(async ({ page }) => {
      await installMockExtension(page, flow.wallet);
      await mockBackend(page, flow.backend);
    });

    test('is signed in the wallet, then submitted', async ({ page }) => {
      await useMockRpc(page);
      await flow.prepare(page);
      await flow.submit(page);

      await expect(page.getByText(flow.success)).toBeVisible();
      expect(await signatureRequests(page)).toBe(1);
      expect(await mockSubmissions(page)).toEqual([flow.method]);
    });

    test('a refusal sends nothing and can be retried', async ({ page }) => {
      await useMockRpc(page);
      await flow.prepare(page);
      await setWallet(page, { sign: 'reject' });
      await flow.submit(page);

      await expect(
        page.getByRole('alert').filter({ hasText: DECLINED }).first(),
      ).toBeVisible();
      expect(await mockSubmissions(page)).toEqual([]);

      await setWallet(page, { sign: 'approve' });
      await flow.submit(page);
      await expect(page.getByText(flow.success)).toBeVisible();
      expect(await mockSubmissions(page)).toEqual([flow.method]);
    });

    test('a wallet that never answers times out and sends nothing', async ({
      page,
    }) => {
      await page.clock.install();
      await useMockRpc(page);
      await flow.prepare(page);
      await setWallet(page, { sign: 'ignore' });
      await flow.submit(page);
      await expect.poll(() => signatureRequests(page)).toBe(1);

      await page.clock.fastForward(PAST_DEADLINE_MS);
      await expect(
        page.getByRole('alert').filter({ hasText: NO_ANSWER }).first(),
      ).toBeVisible();
      expect(await mockSubmissions(page)).toEqual([]);

      await setWallet(page, { sign: 'approve' });
      await flow.submit(page);
      await expect.poll(() => mockSubmissions(page)).toEqual([flow.method]);
    });

    test('a transaction that never confirms is not called a success', async ({
      page,
    }) => {
      // Funding retries once by itself with a higher fee, so both must fail.
      await useMockRpc(page, ['timeout', 'timeout']);
      await flow.prepare(page);
      await flow.submit(page);

      await expect(
        page.getByRole('alert').filter({ hasText: UNCONFIRMED }).first(),
      ).toBeVisible();
      await expect(page.getByText(flow.success)).toHaveCount(0);
    });
  });
}

test('funding that times out is retried with a new signature', async ({
  page,
}) => {
  const funding = FLOWS[0]!;
  await installMockExtension(page, FUNDER);
  await mockBackend(page, funding.backend);
  await useMockRpc(page, ['timeout']);
  await funding.prepare(page);
  await funding.submit(page);

  await expect(page.getByText(funding.success)).toBeVisible();
  // The replacement carries a higher fee, so the wallet has to see it too.
  expect(await signatureRequests(page)).toBe(2);
  expect(await mockSubmissions(page)).toEqual([
    'create_voucher',
    'create_voucher',
  ]);
});
