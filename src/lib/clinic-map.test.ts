import { describe, expect, it } from 'vitest';

import type { Provider } from './api';
import { filterMapClinics } from './clinic-map';

const providers: Provider[] = [
  {
    address: 'GCLINIC11111111111111111111111111111111111111111111111111',
    name: 'Ikeja Clinic',
    country: 'NG',
    status: 'Active',
    registeredAt: '2026-01-01',
    services: [
      { code: 10, label: 'General care', price: '100', priceDisplay: '0.00' },
      {
        code: 11,
        label: 'Vaccination',
        price: '100',
        priceDisplay: '0.00',
        active: false,
      },
    ],
  },
  {
    address: 'GCLINIC22222222222222222222222222222222222222222222222222',
    name: 'Lekki Clinic',
    country: 'NG',
    status: 'Active',
    registeredAt: '2026-01-01',
    services: [
      {
        code: 11,
        label: 'Vaccination',
        price: '100',
        priceDisplay: '0.00',
        active: false,
      },
    ],
  },
];

describe('filterMapClinics', () => {
  it('filters by clinic/service search, active service code, and availability', () => {
    expect(
      filterMapClinics(providers, {
        query: 'ikeja',
        serviceCode: '',
        availability: 'all',
      }).map((provider) => provider.name),
    ).toEqual(['Ikeja Clinic']);
    expect(
      filterMapClinics(providers, {
        query: '',
        serviceCode: '11',
        availability: 'all',
      }),
    ).toEqual([]);
    expect(
      filterMapClinics(providers, {
        query: '',
        serviceCode: '',
        availability: 'available',
      }).map((provider) => provider.name),
    ).toEqual(['Ikeja Clinic']);
    expect(
      filterMapClinics(providers, {
        query: '',
        serviceCode: '',
        availability: 'unavailable',
      }).map((provider) => provider.name),
    ).toEqual(['Lekki Clinic']);
  });
});
