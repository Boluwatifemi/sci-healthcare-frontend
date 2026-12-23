import type { Provider, ServiceCatalogueItem, Voucher } from './api';

/**
 * Matching for the global search (#513).
 *
 * Clinics, services and the wallet's own vouchers are read from the API as
 * lists and matched here. The typed text is never sent anywhere or put in a
 * URL: one box for everything is also where someone will type a patient's
 * name or reference, and those must not leave the browser.
 */

export type SearchGroup = 'vouchers' | 'clinics' | 'services' | 'pages';

/** Where a keyboard user lands first: their own things, then the directory. */
export const SEARCH_GROUPS: readonly SearchGroup[] = [
  'vouchers',
  'clinics',
  'services',
  'pages',
];

/** Results shown per group; the rest are counted, not listed. */
export const GROUP_LIMIT = 6;

/** Dispatched on the window to open the search from anywhere. */
export const OPEN_SEARCH_EVENT = 'sci-open-search';

/** Lower case without accents, so "Ile-Ife" finds "Ilé-Ifẹ̀". */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** True when every word typed appears somewhere in the text. */
export function matchesSearch(text: string, term: string): boolean {
  const haystack = fold(text);
  return fold(term)
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}

/** The digits of "42" or "#42", or null when the term is not a number. */
export function voucherNumber(term: string): string | null {
  return /^#?(\d+)$/.exec(term.trim())?.[1] ?? null;
}

export function searchClinics(providers: Provider[], term: string): Provider[] {
  return providers.filter((provider) =>
    matchesSearch(
      [
        provider.name,
        provider.country,
        ...provider.services.map((service) => service.label),
      ].join(' '),
      term,
    ),
  );
}

export function searchServices(
  services: ServiceCatalogueItem[],
  term: string,
): ServiceCatalogueItem[] {
  return services.filter((service) =>
    matchesSearch([service.code, ...service.labels].join(' '), term),
  );
}

/** The wallet's vouchers as funder and as clinic, each once, newest first. */
export function ownVouchers(...lists: Voucher[][]): Voucher[] {
  const byId = new Map(lists.flat().map((voucher) => [voucher.id, voucher]));
  // Ids are whole numbers as text: the longer one is the larger one.
  return [...byId.values()].sort(
    (a, b) => b.id.length - a.id.length || (a.id < b.id ? 1 : -1),
  );
}

/**
 * Vouchers by number, clinic, service or status. A number matches from its
 * start, with the exact voucher first, so "2" does not bury #2 under #12.
 */
export function searchVouchers(vouchers: Voucher[], term: string): Voucher[] {
  const number = voucherNumber(term);
  if (number !== null) {
    return vouchers
      .filter((voucher) => voucher.id.startsWith(number))
      .sort((a, b) => Number(b.id === number) - Number(a.id === number));
  }
  return vouchers.filter((voucher) =>
    matchesSearch(
      [voucher.provider.name, voucher.serviceLabel ?? '', voucher.status].join(
        ' ',
      ),
      term,
    ),
  );
}
