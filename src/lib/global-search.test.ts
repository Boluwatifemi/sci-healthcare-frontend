import { describe, expect, it } from 'vitest';

import type { Provider, ServiceCatalogueItem, Voucher } from './api';
import {
  matchesSearch,
  ownVouchers,
  searchClinics,
  searchServices,
  searchVouchers,
  voucherNumber,
} from './global-search';

const clinic = (name: string, country: string, ...labels: string[]) =>
  ({ name, country, services: labels.map((label) => ({ label })) }) as Provider;

const voucher = (id: string, over: object = {}) =>
  ({
    id,
    provider: { name: 'Ikeja General Clinic' },
    serviceLabel: 'Malaria test',
    status: 'Funded',
    beneficiaryRef: 'ab'.repeat(32),
    funder: 'GFUNDER',
    ...over,
  }) as Voucher;

const ids = (vouchers: Voucher[]) => vouchers.map(({ id }) => id);

describe('matchesSearch', () => {
  it('ignores case, accents and word order', () => {
    expect(matchesSearch('Ilé-Ifẹ̀ Health Centre', 'ile-ife')).toBe(true);
    expect(matchesSearch('Ikeja General Clinic', 'clinic ikeja')).toBe(true);
    expect(matchesSearch('Ikeja General Clinic', 'ikeja dental')).toBe(false);
  });
});

describe('voucherNumber', () => {
  it.each([
    ['42', '42'],
    ['#42', '42'],
    [' #42 ', '42'],
    ['42a', null],
    ['', null],
  ])('%o is %o', (term, number) => {
    expect(voucherNumber(term)).toBe(number);
  });
});

describe('clinics and services', () => {
  it('finds a clinic by name, country or what it offers', () => {
    const ikeja = clinic('Ikeja General', 'NG', 'Malaria test');
    const lekki = clinic('Lekki Care', 'NG', 'Dental');
    const all = [ikeja, lekki];
    expect(searchClinics(all, 'lekki')).toEqual([lekki]);
    expect(searchClinics(all, 'malaria')).toEqual([ikeja]);
    expect(searchClinics(all, 'ng')).toEqual(all);
  });

  it('finds a service by any of its labels or its code', () => {
    const malaria = { code: 102, labels: ['Malaria test', 'RDT'] };
    const all = [malaria, { code: 101, labels: ['Consult'] }];
    const search = (term: string) =>
      searchServices(all as ServiceCatalogueItem[], term);
    expect(search('rdt')).toEqual([malaria]);
    expect(search('102')).toEqual([malaria]);
  });
});

describe('vouchers', () => {
  it('lists a voucher held in both roles once, newest first', () => {
    const merged = ownVouchers(
      [voucher('9'), voucher('100')],
      [voucher('9'), voucher('21')],
    );
    expect(ids(merged)).toEqual(['100', '21', '9']);
  });

  it('puts the exact number first', () => {
    const all = [voucher('210'), voucher('21'), voucher('12')];
    expect(ids(searchVouchers(all, '#21'))).toEqual(['21', '210']);
  });

  it('matches clinic, service and status together', () => {
    const all = [voucher('1'), voucher('2', { status: 'Settled' })];
    expect(ids(searchVouchers(all, 'malaria settled'))).toEqual(['2']);
  });

  it('does not match on the patient reference or the funder', () => {
    expect(searchVouchers([voucher('1')], 'abab')).toEqual([]);
    expect(searchVouchers([voucher('1')], 'gfunder')).toEqual([]);
  });
});
