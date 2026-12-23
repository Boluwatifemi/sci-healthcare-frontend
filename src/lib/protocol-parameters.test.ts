// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_PROTOCOL_PARAMETERS,
  diffProtocolParameters,
  loadProtocolParameters,
  parseParameterInput,
  saveProtocolParameters,
  validateProtocolParameters,
} from './protocol-parameters';

describe('protocol parameters', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('validates ranges and attester share', () => {
    expect(validateProtocolParameters(DEFAULT_PROTOCOL_PARAMETERS)).toEqual({});
    expect(
      validateProtocolParameters({ ...DEFAULT_PROTOCOL_PARAMETERS, protocolFeeBps: -1 }),
    ).toHaveProperty('protocolFeeBps');
    expect(
      validateProtocolParameters({ ...DEFAULT_PROTOCOL_PARAMETERS, disputeWindowHours: 0 }),
    ).toHaveProperty('disputeWindowHours');
    expect(
      validateProtocolParameters({
        ...DEFAULT_PROTOCOL_PARAMETERS,
        protocolFeeBps: 100,
        attesterShareBps: 200,
      }).attesterShareBps,
    ).toBe('adminParams.error.attesterShareAboveFee');
  });

  it('previews only changed parameters', () => {
    const next = {
      ...DEFAULT_PROTOCOL_PARAMETERS,
      protocolFeeBps: 150,
      voucherExpiryDays: 60,
    };
    expect(diffProtocolParameters(DEFAULT_PROTOCOL_PARAMETERS, next)).toEqual([
      { key: 'protocolFeeBps', from: 100, to: 150 },
      { key: 'voucherExpiryDays', from: 30, to: 60 },
    ]);
    expect(diffProtocolParameters(next, next)).toEqual([]);
  });

  it('saves valid parameters and restores defaults for corrupt storage', () => {
    const next = { ...DEFAULT_PROTOCOL_PARAMETERS, maxOpenVouchers: 250 };
    expect(saveProtocolParameters(next)).toBe(true);
    expect(loadProtocolParameters()).toEqual(next);

    expect(saveProtocolParameters({ ...next, protocolFeeBps: 99999 })).toBe(false);
    expect(loadProtocolParameters()).toEqual(next);

    window.localStorage.setItem('sci:protocol-parameters', '{not json');
    expect(loadProtocolParameters()).toEqual(DEFAULT_PROTOCOL_PARAMETERS);
  });

  it('parses numeric inputs strictly', () => {
    expect(parseParameterInput('120')).toBe(120);
    expect(parseParameterInput(' 12.5 ')).toBe(12.5);
    expect(parseParameterInput('')).toBeNull();
    expect(parseParameterInput('abc')).toBeNull();
    expect(parseParameterInput('12px')).toBeNull();
  });
});
