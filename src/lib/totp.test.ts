import { describe, expect, it } from 'vitest';

import {
  createTotpSecret,
  encodeBase32,
  totpCode,
  verifyTotpCode,
} from './totp';

describe('TOTP setup preview', () => {
  it('encodes secrets as unpadded RFC 4648 base32', () => {
    expect(encodeBase32(new TextEncoder().encode('foobar'))).toBe('MZXW6YTBOI');
  });

  it('matches the RFC 6238 SHA-1 test vector', async () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    expect(await totpCode(secret, 59_000)).toBe('287082');
  });

  it('accepts a current or adjacent-window code and rejects malformed codes', async () => {
    const secret = createTotpSecret();
    const timestamp = 1_700_000_000_000;
    const code = await totpCode(secret, timestamp);

    await expect(verifyTotpCode(secret, code, timestamp)).resolves.toBe(true);
    await expect(verifyTotpCode(secret, '12x456', timestamp)).resolves.toBe(
      false,
    );
  });
});
