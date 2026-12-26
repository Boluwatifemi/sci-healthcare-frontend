import { expect, test, type Page } from '@playwright/test';

import { FUNDER, LOCATED_CLINIC, UNLOCATED_CLINIC } from './fixtures';
import { mockBackend, useMockWallet } from './helpers';

/**
 * Home page map view.
 *
 * Only clinics with published coordinates are mapped; the rest stay in a
 * list below the map so no clinic disappears from the directory. Map tiles
 * are blocked — the assertions are about the directory split and the
 * Leaflet surface, not the imagery.
 */

test.beforeEach(async ({ page }) => {
  await useMockWallet(page, FUNDER);
  await page.route('**tile.openstreetmap.org/**', (route) => route.abort());
});

/** Most tests use one mapped and one unmapped clinic. */
async function defaultClinics(page: Page) {
  await mockBackend(page, { providers: [LOCATED_CLINIC, UNLOCATED_CLINIC] });
}

test('maps clinics with coordinates and lists the rest below', async ({
  page,
}) => {
  await defaultClinics(page);
  await page.goto('/');
  await expect(page.getByText('Verified clinics')).toBeVisible();

  // List view is the default and shows every clinic.
  await expect(page.getByText('Ikeja General Clinic')).toBeVisible();
  await expect(page.getByText('Lekki Care Centre')).toBeVisible();

  await page.getByRole('button', { name: 'Map' }).click();

  // The map renders for the one clinic with coordinates, with attribution.
  await expect(
    page.getByRole('img', { name: 'Map of 1 clinic with published locations' }),
  ).toBeVisible();
  await expect(page.getByText('OpenStreetMap')).toBeVisible();

  // The clinic without a location is listed below, not dropped.
  await expect(
    page.getByText('Clinics without a published location'),
  ).toBeVisible();
  await expect(page.getByText('Lekki Care Centre')).toBeVisible();
  // The located clinic is on the map, and in the list alternative under it
  // (#501), collapsed until asked for.
  const mapList = page.locator('details', {
    hasText: 'List the 1 clinic on the map',
  });
  await expect(mapList.getByText('Ikeja General Clinic')).toBeHidden();
  await mapList.getByText('List the 1 clinic on the map').click();
  await expect(
    mapList.getByRole('link', { name: /Ikeja General Clinic/ }),
  ).toHaveAttribute('href', new RegExp(`/clinics/${LOCATED_CLINIC.address}$`));
});

test('clusters clinics that overlap and splits them on zoom (#501)', async ({
  page,
}) => {
  // Two clinics ~150m apart: one spot at the zoom the map opens at.
  const neighbour = {
    ...LOCATED_CLINIC,
    address: FUNDER,
    name: 'Yaba Family Clinic',
    location: { lat: 6.6028, lng: 3.3525 },
  };
  await mockBackend(page, {
    providers: [LOCATED_CLINIC, neighbour, UNLOCATED_CLINIC],
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Map' }).click();

  const cluster = page.locator('.clinic-cluster');
  await expect(cluster).toHaveText('2');
  await expect(cluster).toHaveAttribute(
    'aria-label',
    '2 clinics here. Zoom in to see them.',
  );
  // Individual markers are SVG paths; none yet.
  await expect(page.locator('path.leaflet-interactive')).toHaveCount(0);

  await cluster.click();

  await expect(cluster).toHaveCount(0);
  await expect(page.locator('path.leaflet-interactive')).toHaveCount(2);

  // Both are still reachable without the map.
  const mapList = page.locator('details', {
    hasText: 'List the 2 clinics on the map',
  });
  await mapList.getByText('List the 2 clinics on the map').click();
  await expect(mapList.getByRole('link')).toHaveCount(2);
});

test('a cluster opens with the keyboard (#501)', async ({ page }) => {
  const neighbour = {
    ...LOCATED_CLINIC,
    address: FUNDER,
    name: 'Yaba Family Clinic',
    location: { lat: 6.6028, lng: 3.3525 },
  };
  await mockBackend(page, { providers: [LOCATED_CLINIC, neighbour] });

  await page.goto('/');
  await page.getByRole('button', { name: 'Map' }).click();

  const cluster = page.locator('.clinic-cluster');
  await expect(cluster).toHaveText('2');
  await cluster.focus();
  await page.keyboard.press('Enter');

  await expect(page.locator('path.leaflet-interactive')).toHaveCount(2);
});

test('a map that fails to load leaves the rest of the directory up (#169)', async ({
  page,
}) => {
  await defaultClinics(page);
  await page.goto('/');
  await expect(page.getByText('Lekki Care Centre')).toBeVisible();

  // The map's code is fetched only when the view opens; failing that chunk
  // is a map crash the user can actually meet on a flaky connection.
  await page.route('**/_next/static/chunks/**', (route) => route.abort());
  await page.getByRole('button', { name: 'Map' }).click();

  await expect(page.getByText('The map could not be downloaded')).toBeVisible();
  await expect(
    page.getByText('Clinics without a published location'),
  ).toBeVisible();
  await expect(page.getByText('Lekki Care Centre')).toBeVisible();
  await expect(page.getByText('Something went wrong')).toHaveCount(0);
});

test('full map filters clinics by search, service, and service availability', async ({
  page,
}) => {
  await defaultClinics(page);
  await page.goto('/clinics/map');
  await expect(page.getByRole('heading', { name: 'Clinic map' })).toBeVisible();
  await expect(
    page.getByRole('img', { name: 'Map of 1 clinic with published locations' }),
  ).toBeVisible();

  await page.getByLabel('Search').fill('Lekki');
  await expect(page.getByText('Lekki Care Centre')).toBeVisible();
  await expect(page.getByRole('img', { name: /Map of/ })).toHaveCount(0);

  await page.getByLabel('Search').fill('');
  await page.getByLabel('Service type').selectOption({ label: 'Malaria test' });
  await expect(
    page.getByRole('img', { name: 'Map of 1 clinic with published locations' }),
  ).toBeVisible();
  await expect(page.getByText('Lekki Care Centre')).toHaveCount(0);

  await page
    .getByLabel('Service availability')
    .selectOption('unavailable');
  await expect(page.getByText('No clinics match these filters.')).toBeVisible();
});
