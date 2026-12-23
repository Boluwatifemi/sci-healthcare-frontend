import { describe, expect, it } from 'vitest';

import type { Provider } from '@/lib/api';
import { compareClinics, distanceKm } from './clinic-compare';

const clinic = (address: string, lat: number | null, price: string) =>
  ({
    address,
    name: address,
    country: 'NG',
    status: 'Active',
    registeredAt: '',
    services: [{ code: 1, label: 'GP visit', price }],
    location: lat === null ? null : { lat, lng: 0 },
  }) as unknown as Provider;

describe('clinic comparison (#545)', () => {
  it('measures distance from the first pinned clinic', () => {
    const { rows, services } = compareClinics(
      [clinic('a', 0, '10'), clinic('b', 1, '20'), clinic('c', null, '30')],
      ['a', 'b', 'c', 'gone'],
    );
    expect(rows.map((r) => r.address)).toEqual(['a', 'b', 'c']);
    expect(rows[0]!.distance).toBe(0);
    expect(rows[1]!.distance).toBeCloseTo(111.2, 0);
    expect(rows[2]!.distance).toBeNull();
    expect(services).toEqual([['1', 'GP visit']]);
    expect(rows[1]!.prices).toEqual({ 1: 20 });
  });

  it('is zero for the same point', () => {
    expect(distanceKm({ lat: 6.5, lng: 3.4 }, { lat: 6.5, lng: 3.4 })).toBe(0);
  });
});
