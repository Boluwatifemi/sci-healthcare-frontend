import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import {
  CLAIMED_VOUCHER,
  CLINIC,
  FUNDED_VOUCHER,
  FUNDER,
  SERVICE_BY_CODE,
  SERVICE_CATALOGUE,
} from './fixtures';
import { hydrated, mockBackend, useMockWallet } from './helpers';

/**
 * Global search (#513): one box over clinics, services and the wallet's own
 * vouchers, grouped by kind and usable without a mouse.
 */

const BACKEND = {
  provider: CLINIC,
  services: SERVICE_CATALOGUE,
  serviceByCode: SERVICE_BY_CODE,
  vouchers: [FUNDED_VOUCHER('21'), CLAIMED_VOUCHER('210')],
  voucherById: { 21: FUNDED_VOUCHER('21'), 99: FUNDED_VOUCHER('99') },
};

async function openSearch(page: Page) {
  const button = page
    .getByRole('banner')
    .getByRole('button', { name: 'Search' });
  await hydrated(button);
  await button.click();
  const box = page.getByRole('combobox', {
    name: 'Search clinics, services and your vouchers',
  });
  await expect(box).toBeFocused();
  return box;
}

const group = (page: Page, name: string) =>
  page.getByRole('listbox').getByRole('group', { name, exact: true });

test('one term returns results grouped by source', async ({ page }) => {
  await useMockWallet(page, FUNDER);
  await mockBackend(page, BACKEND);
  await page.goto('/how-it-works');

  const box = await openSearch(page);
  await box.fill('outpatient');

  await expect(
    group(page, 'Your vouchers').getByRole('option', {
      name: /Open voucher #21 .*Outpatient consult/,
    }),
  ).toBeVisible();
  // The clinic offers the service; its own name does not contain the term.
  await expect(
    group(page, 'Clinics').getByRole('option', { name: /Ikeja General/ }),
  ).toBeVisible();
  await expect(
    group(page, 'Services').getByRole('option', {
      name: /Outpatient consult From \$3\.00 at 2 clinics/,
    }),
  ).toBeVisible();
});

test('the keyboard moves through every group and opens a result', async ({
  page,
}) => {
  await useMockWallet(page, FUNDER);
  await mockBackend(page, BACKEND);
  await page.goto('/how-it-works');

  const box = await openSearch(page);
  await box.fill('outpatient');
  const options = page
    .getByRole('listbox', { name: 'Search results' })
    .getByRole('option');
  await expect(options).toHaveCount(4); // two vouchers, a clinic, a service
  await expect(options.first()).toHaveAttribute('aria-selected', 'true');

  // Focus stays in the box; the active option is announced from there.
  for (let i = 1; i < 4; i++) {
    await box.press('ArrowDown');
    await expect(options.nth(i)).toHaveAttribute('aria-selected', 'true');
    await expect(box).toHaveAttribute(
      'aria-activedescendant',
      (await options.nth(i).getAttribute('id'))!,
    );
  }
  await expect(box).toBeFocused();
  await box.press('ArrowDown'); // wraps to the first
  await expect(options.first()).toHaveAttribute('aria-selected', 'true');
  await box.press('ArrowUp'); // and back to the last, the service
  await box.press('Enter');

  await expect(page).toHaveURL(/\/services\/101$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a number finds own vouchers first and opens any other', async ({
  page,
}) => {
  await useMockWallet(page, FUNDER);
  await mockBackend(page, BACKEND);
  await page.goto('/');

  const box = await openSearch(page);
  await box.fill('21');
  const vouchers = group(page, 'Your vouchers').getByRole('option');
  await expect(vouchers).toHaveCount(2);
  await expect(vouchers.first()).toContainText('#21');

  await box.fill('99');
  await expect(vouchers).toHaveCount(1);
  await expect(vouchers).toContainText('Open any voucher by its number');
  await box.press('Enter');
  await expect(page).toHaveURL(/\/vouchers\/99$/);
});

test('without a wallet it says how to include vouchers', async ({ page }) => {
  await mockBackend(page, BACKEND);
  await page.goto('/');
  const box = await openSearch(page);
  await box.fill('outpatient');

  await expect(group(page, 'Services')).toBeVisible();
  await expect(group(page, 'Your vouchers')).toHaveCount(0);
  await expect(
    page.getByText('Connect a wallet to search your vouchers too.'),
  ).toBeVisible();
});

test('a source that fails is reported and does not hide the others', async ({
  page,
}) => {
  await mockBackend(page, BACKEND);
  await page.route('http://localhost:8080/services', (route) => route.abort());
  await page.goto('/');
  const box = await openSearch(page);
  await box.fill('outpatient');

  await expect(group(page, 'Clinics')).toBeVisible();
  await expect(
    page.getByText('Some results could not be loaded'),
  ).toBeVisible();
});

test('nothing typed leaves the browser', async ({ page }) => {
  await useMockWallet(page, FUNDER);
  await mockBackend(page, BACKEND);
  await page.goto('/how-it-works');

  const requests: string[] = [];
  page.on('request', (request) =>
    requests.push(`${request.url()} ${request.postData() ?? ''}`),
  );
  const box = await openSearch(page);
  await box.pressSequentially('Amina-Bello');
  await expect(page.getByText('Nothing matches')).toBeVisible();

  expect(requests.length).toBeGreaterThan(0); // the lists did load
  expect(requests.filter((r) => /amina/i.test(r))).toEqual([]);
  expect(page.url()).not.toMatch(/amina/i);
});

test('it opens from the keyboard, and Escape returns there', async ({
  page,
}) => {
  await mockBackend(page, BACKEND);
  await page.goto('/');
  const button = page
    .getByRole('banner')
    .getByRole('button', { name: 'Search' });
  await hydrated(button);
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('combobox', { name: /^Search/ })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(button).toBeFocused();
});

for (const theme of ['light', 'dark']) {
  test(`open results have no accessibility violations (${theme})`, async ({
    page,
  }) => {
    await page.addInitScript(
      (value) => window.localStorage.setItem('sci-theme', value),
      theme,
    );
    await useMockWallet(page, FUNDER);
    await mockBackend(page, BACKEND);
    await page.goto('/how-it-works');
    const box = await openSearch(page);
    await box.fill('outpatient');
    await expect(group(page, 'Services')).toBeVisible();

    const { violations } = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .analyze();
    expect(violations).toEqual([]);
  });
}
