import { expect, test } from '@playwright/test';

import { blockAnalytics } from '../analytics-guard';
import { E2E_CONTRACTS } from './contracts';
import {
  CLAIMED_VOUCHER,
  CLINIC,
  FUNDER,
  REFUNDABLE_VOUCHER,
} from './fixtures';
import {
  hydrated,
  mockBackend,
  mockInvokes,
  useMockWallet,
} from './helpers';

/**
 * #494 bulk import, #495 needs-attention inbox, #496 glossary tooltips and
 * #497 help page, end to end with the mock wallet, RPC and API.
 */

test.describe('recipients import (#494)', () => {
  test.beforeEach(async ({ page }) => {
    await useMockWallet(page, FUNDER);
    await blockAnalytics(page);
    await mockBackend(page, { provider: CLINIC });
  });

  test('a well-formed file becomes a reviewable batch, malformed rows are reported', async ({
    page,
  }) => {
    await page.goto('/my');
    // The buttons beside this link move once the wallet and its vouchers have
    // loaded; a click aimed before that can land where the link was.
    await expect(page.getByText('No vouchers yet.')).toBeVisible();
    const importLink = page.getByRole('link', { name: 'Fund from a list' });
    await hydrated(importLink);
    await importLink.click();
    await expect(page).toHaveURL(/\/my\/import$/);
    await expect(
      page.getByRole('heading', { name: 'Fund vouchers from a list' }),
    ).toBeVisible();

    const csv = [
      'patient,clinic,service,amount',
      `CARD-1,${CLINIC.address},101,`,
      `CARD-2,${CLINIC.address},101,3.5`,
      `CARD-3,not-a-clinic,101,`,
      `CARD-4,${CLINIC.address},999,`,
    ].join('\n');
    await hydrated(page.getByLabel('Choose a file'));
    await page.getByLabel('Choose a file').setInputFiles({
      name: 'recipients.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv),
    });

    await expect(
      page.getByText('Rows ready: 2 of 4. Problems found: 2.'),
    ).toBeVisible();
    const issues = page
      .getByRole('alert')
      .filter({ hasText: 'problems to fix' });
    await expect(issues).toContainText('Line 4:');
    await expect(issues).toContainText(
      '“not-a-clinic” is not a Stellar address',
    );
    await expect(issues).toContainText('Line 5:');
    await expect(issues).toContainText(
      'Ikeja General Clinic does not list service 999.',
    );

    const table = page.getByRole('table', {
      name: 'Vouchers that will be created',
    });
    await expect(table.getByRole('row')).toHaveCount(3);
    await expect(table).toContainText('CARD-2');
    await expect(table).toContainText('$3.5');

    // Nothing is signed before a key is given and Fund is pressed.
    await expect(page.getByText(/Enter or generate a batch key/)).toBeVisible();
    expect(await mockInvokes(page)).toEqual([]);

    await page.getByRole('button', { name: 'Generate' }).click();
    await expect(page.getByText('Keep this key safe.')).toBeVisible();

    await page.getByRole('button', { name: 'Fund 2 vouchers' }).click();
    await expect(page.getByText('2 vouchers funded.')).toBeVisible();

    const creates = (await mockInvokes(page)).filter(
      (c) => c.method === 'create_voucher',
    );
    expect(creates).toHaveLength(2);
    expect(creates[0]).toMatchObject({ contractId: E2E_CONTRACTS.voucher });
  });

  test('a row can be left out of the batch before funding', async ({
    page,
  }) => {
    await page.goto('/my/import');
    await hydrated(page.getByLabel('Or paste CSV or JSON'));
    await page.getByLabel('Or paste CSV or JSON').fill(
      JSON.stringify([
        { patient: 'A', clinic: CLINIC.address, service: 101 },
        { patient: 'B', clinic: CLINIC.address, service: 102 },
      ]),
    );
    await page.getByRole('button', { name: 'Check pasted text' }).click();
    await expect(
      page.getByText('Rows ready: 2 of 2. Problems found: 0.'),
    ).toBeVisible();

    await page.getByRole('checkbox', { name: /Line 2/ }).uncheck();
    await expect(
      page.getByRole('button', { name: 'Fund 1 voucher' }),
    ).toBeVisible();
  });
});

test.describe('needs-attention inbox (#495)', () => {
  test('groups what awaits the wallet by role, with deep links', async ({
    page,
  }) => {
    await useMockWallet(page, FUNDER);
    await blockAnalytics(page);
    await mockBackend(page, {
      provider: CLINIC,
      vouchers: [REFUNDABLE_VOUCHER('11'), CLAIMED_VOUCHER('12')],
    });

    await page.goto('/inbox');
    await expect(
      page.getByRole('heading', { name: 'Needs attention' }),
    ).toBeVisible();

    const funder = page.getByRole('region', { name: /As a funder/ });
    await expect(funder.getByText('Refund available')).toBeVisible();
    await expect(
      funder.getByText('Claim to review before it settles'),
    ).toBeVisible();
    await expect(
      funder.getByRole('link', { name: /Refund available/ }),
    ).toHaveAttribute('href', '/vouchers/11');

    // The funder is not the clinic for these vouchers.
    const clinic = page.getByRole('region', { name: /As a clinic/ });
    await expect(
      clinic.getByText('Nothing for this wallet to claim or settle.'),
    ).toBeVisible();

    // The mock registry reports every wallet as an attester.
    const attester = page.getByRole('region', { name: /As an attester/ });
    await expect(
      attester.getByRole('link', { name: /Claim awaiting your confirmation/ }),
    ).toHaveAttribute('href', '/vouchers/12');

    await expect(page.getByText('3 items need your attention.')).toBeVisible();
  });

  test('asks for a wallet when none is connected', async ({ page }) => {
    await blockAnalytics(page);
    await mockBackend(page, {});
    await page.goto('/inbox');
    await expect(
      page.getByText('Connect a wallet to see what needs your attention'),
    ).toBeVisible();
  });
});

test.describe('glossary tooltips (#496)', () => {
  test('a key term shows its definition on focus and hides on Escape', async ({
    page,
  }) => {
    await blockAnalytics(page);
    await mockBackend(page, { provider: CLINIC });
    await page.goto('/');

    const term = page.getByRole('button', {
      name: 'Escrow (Funders)',
      exact: true,
    });
    await hydrated(term);
    await term.focus();
    const tooltip = page.getByRole('tooltip');
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText(
      'USDC held by the voucher contract itself',
    );
    await expect(term).toHaveAccessibleDescription(
      /USDC held by the voucher contract itself/,
    );

    await page.keyboard.press('Escape');
    await expect(tooltip).toBeHidden();
    await expect(term).toBeFocused();
  });

  test('the glossary on How it works lists the same definitions', async ({
    page,
  }) => {
    await blockAnalytics(page);
    await page.goto('/how-it-works');
    await expect(page.getByRole('heading', { name: 'Glossary' })).toBeVisible();
    await expect(page.locator('#glossary-disputeWindow')).toContainText(
      'A fixed period after attestation',
    );
  });
});

test.describe('help and troubleshooting (#497)', () => {
  test('each problem has an anchored, localized section', async ({ page }) => {
    await blockAnalytics(page);
    await page.goto('/help#low-xlm');
    await expect(
      page.getByRole('heading', { name: 'Not enough XLM' }),
    ).toBeVisible();
    for (const title of [
      'No wallet found',
      'Signature declined',
      'Data not loading',
    ]) {
      await expect(page.getByRole('heading', { name: title })).toBeVisible();
    }

    // The same sections follow the visitor's language (footer switcher).
    await hydrated(page.locator('#language-select'));
    await page.locator('#language-select').selectOption('fr');
    await expect(
      page.getByRole('heading', { name: 'Pas assez de XLM' }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Signature refusée' }),
    ).toBeVisible();
  });

  test('an API failure links to the matching section', async ({ page }) => {
    await blockAnalytics(page);
    await page.route('http://localhost:8080/**', (route) =>
      route.abort('connectionrefused'),
    );
    await page.goto('/');

    const link = page.getByRole('link', { name: 'How to fix this' }).first();
    await expect(link).toBeVisible({ timeout: 15_000 });
    await expect(link).toHaveAttribute('href', '/help#api-down');
    await link.click();
    await expect(
      page.getByRole('heading', { name: 'Data not loading' }),
    ).toBeVisible();
  });
});
