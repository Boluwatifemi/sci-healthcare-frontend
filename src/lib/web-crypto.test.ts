import { afterEach, describe, expect, it, vi } from 'vitest';

import { beneficiaryRef } from './beneficiary';
import { humaniseError } from './errors';
import { presenceCommitment } from './presence-proof';
import { CryptoUnavailableError, subtleCrypto } from './web-crypto';

afterEach(() => vi.unstubAllGlobals());

describe('subtleCrypto', () => {
  it('returns the platform implementation', () => {
    expect(subtleCrypto()).toBe(crypto.subtle);
  });

  it.each([{}, undefined])('explains itself when missing (%o)', (value) => {
    vi.stubGlobal('crypto', value);
    expect(subtleCrypto).toThrow(CryptoUnavailableError);
  });

  it('stops patient references and presence codes with that reason', async () => {
    vi.stubGlobal('crypto', {});
    await expect(beneficiaryRef('CARD-1', 'k'.repeat(32))).rejects.toThrow(
      CryptoUnavailableError,
    );
    await expect(presenceCommitment('ab')).rejects.toThrow(
      CryptoUnavailableError,
    );
    for (const locale of ['fr', 'sw', 'yo'])
      expect(
        humaniseError(new CryptoUnavailableError(), undefined, locale),
      ).not.toBe(new CryptoUnavailableError().message);
  });
});
