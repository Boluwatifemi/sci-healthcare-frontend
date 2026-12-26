import { expect, test } from '@playwright/test';

import { blockAnalytics } from '../analytics-guard';
import { mockBackend } from './helpers';

/** This device and the patient keys saved on it (#509). */

const PATIENTS = 'sci:saved-patients';

test.beforeEach(async ({ page }) => {
  await blockAnalytics(page);
  await mockBackend(page, {});
});

test('names the device and forgets its keys, leaving other devices alone', async ({
  page,
  browser,
}) => {
  const patients = JSON.stringify([
    { nickname: 'Mum', identifier: 'patient-one', key: 'a'.repeat(43) },
  ]);

  // A second browser profile stands in for a second device.
  const other = await browser.newContext({ serviceWorkers: 'block' });
  const otherPage = await other.newPage();
  await blockAnalytics(otherPage);
  await mockBackend(otherPage, {});

  for (const device of [page, otherPage]) {
    await device.goto('/settings');
    await device.evaluate(
      ([key, value]) => localStorage.setItem(key!, value!),
      [PATIENTS, patients],
    );
    await device.reload();
  }

  await page.getByLabel('Device name').fill('Clinic tablet');
  await page.getByRole('button', { name: 'Save name' }).click();
  await page.reload();
  await expect(page.getByLabel('Device name')).toHaveValue('Clinic tablet');
  await expect(page.getByTestId('device-keys-summary')).toHaveText(
    '1 patient key is saved here.',
  );

  await page.getByRole('button', { name: 'Forget saved keys' }).click();
  const dialog = page.getByRole('dialog', {
    name: 'Forget the keys on Clinic tablet?',
  });
  await dialog.getByRole('button', { name: 'Forget keys' }).click();
  await expect(page.getByTestId('device-keys-summary')).toHaveText(
    'No patient keys are saved here.',
  );
  expect(
    await page.evaluate((key) => localStorage.getItem(key), PATIENTS),
  ).toBeNull();

  expect(
    await otherPage.evaluate((key) => localStorage.getItem(key), PATIENTS),
  ).toBe(patients);
  await other.close();
});

test('a lost passphrase leads to forgetting the locked keys', async ({
  page,
}) => {
  // The shape the app stores, with contents no passphrase opens.
  await page.addInitScript((key) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem(
      key,
      JSON.stringify({
        version: 1,
        kdf: 'PBKDF2-SHA-256',
        iterations: 310_000,
        salt: btoa('salt'),
        iv: btoa('iv'),
        ciphertext: btoa('ciphertext'),
      }),
    );
  }, PATIENTS);
  await page.goto('/my');
  await page
    .getByRole('link', { name: /Lost the passphrase/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByTestId('device-keys-summary')).toContainText(
    'locked with a passphrase',
  );
  await page.getByRole('button', { name: 'Forget saved keys' }).click();
  await page.getByRole('button', { name: 'Forget keys', exact: true }).click();
  await expect(page.getByTestId('device-keys-summary')).toHaveText(
    'No patient keys are saved here.',
  );
});
