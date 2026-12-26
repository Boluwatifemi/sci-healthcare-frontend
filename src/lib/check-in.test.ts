import { describe, expect, it } from 'vitest';

import { checkInProblem, checkInStepNumber, parseCheckInCode } from './check-in';

const CLINIC = 'GDOOMATUOJPLIQMQ4WWXBEWR5UMKJW65CFKJJW3LV7XZYIEQHZPDQZKBK';
const OTHER = 'GDUPQ2ZJ7XLKWJ5HQ4SXN3VYB6TWB4TQHWZLC7XIIRQ5NBL5X3QJG45';
const NOW = Date.parse('2026-12-16T12:00:00Z');

describe('parseCheckInCode (#505)', () => {
  it.each([
    ['42', '42'],
    ['  42\n', '42'],
    ['#42', '42'],
    ['# 42', '42'],
    ['0042', '42'],
    ['0', '0'],
    ['https://app.example/vouchers/42?contract=CABC', '42'],
    ['/vouchers/42', '42'],
    ['https://app.example/vouchers/42#top', '42'],
    ['{"id":"42"}', '42'],
    ['{"voucherId":42}', '42'],
    ['{"id":"#42"}', '42'],
  ])('reads %j as voucher %s', (raw, id) => {
    expect(parseCheckInCode(raw)).toEqual({ voucherId: id, presenceSecret: null });
  });

  it('keeps the presence code from a presence pass', () => {
    expect(
      parseCheckInCode('sci-healthcare:presence:42:1A2B3C4D5E6F7A8B9C0D1E2F3A4B5C6D'),
    ).toEqual({ voucherId: '42', presenceSecret: '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d' });
  });

  it.each([
    '',
    '   ',
    'abc',
    '42abc',
    '-1',
    '4.2',
    '/vouchers/abc',
    '/vouchers/42abc',
    '{"id":"abc"}',
    '{"name":"42"}',
    '{not json}',
    '123456789012345678901',
  ])('rejects %j', (raw) => {
    expect(parseCheckInCode(raw)).toBeNull();
  });
});

describe('checkInProblem (#505)', () => {
  const funded = {
    provider: { address: CLINIC, name: 'Kibera Health Centre', country: 'KE' },
    status: 'Funded' as const,
    expiresAt: '2027-01-01T00:00:00Z',
  };

  it('lets this clinic claim a funded, unexpired voucher', () => {
    expect(checkInProblem(funded, CLINIC, NOW)).toBeNull();
  });

  it('refuses a voucher funded to another clinic', () => {
    expect(
      checkInProblem({ ...funded, provider: { ...funded.provider, address: OTHER } }, CLINIC, NOW),
    ).toBe('wrong-clinic');
  });

  it.each(['Claimed', 'Attested', 'Settled'] as const)(
    'reports a %s voucher as already claimed',
    (status) => {
      expect(checkInProblem({ ...funded, status }, CLINIC, NOW)).toBe('already-claimed');
    },
  );

  it.each(['Disputed', 'Refunded'] as const)('cannot claim a %s voucher', (status) => {
    expect(checkInProblem({ ...funded, status }, CLINIC, NOW)).toBe('not-claimable');
  });

  it('refuses an expired voucher before the wallet is asked', () => {
    expect(checkInProblem({ ...funded, expiresAt: '2026-12-16T12:00:00Z' }, CLINIC, NOW)).toBe(
      'expired',
    );
  });

  it('checks the clinic first, so another clinic learns nothing else', () => {
    expect(
      checkInProblem(
        { ...funded, status: 'Refunded', provider: { ...funded.provider, address: OTHER } },
        CLINIC,
        NOW,
      ),
    ).toBe('wrong-clinic');
  });
});

describe('checkInStepNumber', () => {
  it('numbers the steps from one', () => {
    expect(checkInStepNumber('code')).toBe(1);
    expect(checkInStepNumber('patient')).toBe(2);
    expect(checkInStepNumber('claim')).toBe(3);
  });
});
