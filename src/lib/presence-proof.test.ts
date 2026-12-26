import { describe, expect, it } from 'vitest';

import {
  generatePresenceSecret,
  getScannedPresenceCode,
  normalisePresenceCode,
  parsePresenceQrPayload,
  presenceCommitment,
  presenceQrPayload,
  saveScannedPresenceCode,
} from './presence-proof';

describe('presence proof', () => {
  it('matches the known SHA-256 commitment', async () => {
    // SHA-256 of the bytes 0x00..0x0f.
    expect(await presenceCommitment('000102030405060708090a0b0c0d0e0f')).toBe(
      'be45cb2605bf36bebde684841a28f0fd43c69850a3dce5fedba69928ee3a8991',
    );
  });

  it('generates a fresh 16-byte secret whose commitment matches', async () => {
    const a = generatePresenceSecret();
    const b = generatePresenceSecret();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toBe(b);
    expect(await presenceCommitment(a)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('round-trips the patient QR payload', () => {
    const secret = generatePresenceSecret();
    const payload = presenceQrPayload('42', secret);
    expect(payload).not.toContain('http');
    expect(parsePresenceQrPayload(payload)).toEqual({
      voucherId: '42',
      secret,
    });
    expect(parsePresenceQrPayload('voucher 42')).toBeNull();
  });

  it('normalises a presence code typed at the desk (#490)', () => {
    const code = '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d';
    expect(normalisePresenceCode(code)).toBe(code);
    expect(normalisePresenceCode(code.toUpperCase())).toBe(code);
    expect(
      normalisePresenceCode('1a2b 3c4d-5e6f 7a8b 9c0d 1e2f 3a4b 5c6d'),
    ).toBe(code);
    expect(normalisePresenceCode(`0x${code}`)).toBe(code);
    expect(normalisePresenceCode(generatePresenceSecret())).toMatch(
      /^[0-9a-f]{32}$/,
    );
  });

  it('rejects a presence code with a dropped or wrong character', () => {
    expect(normalisePresenceCode('')).toBeNull();
    expect(normalisePresenceCode('1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6')).toBeNull();
    expect(
      normalisePresenceCode('1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6dd'),
    ).toBeNull();
    expect(
      normalisePresenceCode('1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6g'),
    ).toBeNull();
  });

  it('keeps a scanned code per voucher for the claim screen', () => {
    const code = generatePresenceSecret();
    expect(getScannedPresenceCode('42')).toBeNull();
    saveScannedPresenceCode('42', code);
    expect(getScannedPresenceCode('42')).toBe(code);
    expect(getScannedPresenceCode('43')).toBeNull();
  });
});
