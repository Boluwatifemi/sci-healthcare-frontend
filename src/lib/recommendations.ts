import type { Provider, Service, Voucher } from './api';

/**
 * Smart voucher recommendations for funders (#584).
 *
 * Recommendations are derived only from data already on the page: the
 * funder's own vouchers and the public clinic directory. Nothing is sent to
 * the indexer to rank them, and the score is deterministic so a live refresh
 * does not reshuffle the list.
 *
 * Signals:
 * - past clinic: the funder has funded this clinic before
 * - past service: the funder has funded this service before
 * - region: the clinic is in a country the funder has funded before
 * - high-impact: a clinic/service pair the funder has not paid for yet
 */

export type RecommendationReason =
  | 'past-clinic'
  | 'past-service'
  | 'region'
  | 'high-impact';

export type Recommendation = {
  provider: Provider;
  service: Service;
  score: number;
  reasons: RecommendationReason[];
};

const ACTIVE_STATUSES = new Set(['Funded', 'Claimed', 'Attested']);

export function recommendVouchers(
  providers: Provider[],
  vouchers: Voucher[],
  limit = 4,
): Recommendation[] {
  if (limit <= 0) return [];

  const clinicCounts = new Map<string, number>();
  const serviceCounts = new Map<number, number>();
  const countryCounts = new Map<string, number>();
  const paidPairs = new Set<string>();
  const activePairs = new Set<string>();

  for (const voucher of vouchers) {
    const clinic = voucher.provider.address;
    const country = voucher.provider.country;
    clinicCounts.set(clinic, (clinicCounts.get(clinic) ?? 0) + 1);
    serviceCounts.set(
      voucher.serviceCode,
      (serviceCounts.get(voucher.serviceCode) ?? 0) + 1,
    );
    countryCounts.set(country, (countryCounts.get(country) ?? 0) + 1);
    const pair = `${clinic}:${voucher.serviceCode}`;
    paidPairs.add(pair);
    if (ACTIVE_STATUSES.has(voucher.status)) activePairs.add(pair);
  }

  const candidates: Recommendation[] = [];

  for (const provider of providers) {
    if (provider.status !== 'Active') continue;
    for (const service of provider.services) {
      if (service.active === false) continue;
      const pair = `${provider.address}:${service.code}`;
      // Do not ask a funder to pay twice for care that is still in flight.
      if (activePairs.has(pair)) continue;

      const reasons: RecommendationReason[] = [];
      let score = 0;

      if ((clinicCounts.get(provider.address) ?? 0) > 0) {
        reasons.push('past-clinic');
        score += 40;
      }
      if ((serviceCounts.get(service.code) ?? 0) > 0) {
        reasons.push('past-service');
        score += 20;
      }
      if ((countryCounts.get(provider.country) ?? 0) > 0) {
        reasons.push('region');
        score += 25;
      }
      if (!paidPairs.has(pair)) {
        reasons.push('high-impact');
        score += 10;
      }

      candidates.push({ provider, service, score, reasons });
    }
  }

  return candidates
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.provider.name.localeCompare(b.provider.name) ||
        a.service.label.localeCompare(b.service.label) ||
        a.service.code - b.service.code,
    )
    .slice(0, limit);
}
