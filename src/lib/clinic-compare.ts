import { providerLocation, type Provider } from '@/lib/api';

/** Great-circle distance in kilometres. */
export function distanceKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) *
      Math.cos(rad(b.lat)) *
      Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type ComparisonRow = {
  address: string;
  name: string;
  country: string;
  /** Kilometres from the first pinned clinic; null when either has no location. */
  distance: number | null;
  /** Price in token base units, keyed by service code. */
  prices: Record<string, number>;
};

/**
 * Rows for the pinned clinics, plus every service any of them offers.
 * Distance is measured from the first pinned clinic: the app's security
 * headers switch the browser's geolocation off.
 */
export function compareClinics(
  providers: Provider[],
  pinned: readonly string[],
) {
  const chosen = pinned
    .map((address) => providers.find((p) => p.address === address))
    .filter((p): p is Provider => p !== undefined);
  const from = chosen[0] ? providerLocation(chosen[0]) : null;
  const services = new Map<string, string>();
  const rows: ComparisonRow[] = chosen.map((p) => {
    const at = providerLocation(p);
    for (const s of p.services) services.set(String(s.code), s.label);
    return {
      address: p.address,
      name: p.name,
      country: p.country,
      distance: from && at ? distanceKm(from, at) : null,
      // shortcut: Number is for sorting and display only; inexact past 2^53 base units.
      prices: Object.fromEntries(
        p.services.map((s) => [s.code, Number(s.price)]),
      ),
    };
  });
  return { rows, services: [...services] };
}
