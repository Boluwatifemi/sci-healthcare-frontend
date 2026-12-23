import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { humaniseError } from './errors';
import {
  WALLET_SIGN_TIMEOUT_MS,
  WalletRejectedError,
  WalletTimeoutError,
  askWallet,
  errorText,
  toWalletError,
} from './wallet-errors';

describe('errorText', () => {
  it('reads Errors, strings and the kit’s plain objects', () => {
    expect(errorText(new Error('boom'))).toBe('boom');
    expect(errorText('boom')).toBe('boom');
    expect(errorText({ code: -1, message: 'boom' })).toBe('boom');
  });

  it('never shows "[object Object]"', () => {
    expect(errorText({ code: -1 })).not.toContain('[object');
    expect(humaniseError({ code: -1, message: 'Locked' })).toBe('Locked');
  });
});

describe('toWalletError', () => {
  it.each([
    { code: -4, message: 'anything' },
    { code: -1, message: 'The user rejected this request.' },
    { code: -1, message: 'User declined access' },
    new Error('Request denied'),
    Object.assign(new Error('not allowed'), { name: 'NotAllowedError' }),
  ])('recognises a refusal: %o', (err) => {
    expect(toWalletError(err)).toBeInstanceOf(WalletRejectedError);
  });

  it('keeps any other failure readable', () => {
    const failure = toWalletError({ code: -3, message: 'Wallet is locked' });
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(WalletRejectedError);
    expect(failure.message).toBe('Wallet is locked');
  });
});

describe('askWallet', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('passes the answer through and clears its timer', async () => {
    await expect(askWallet(async () => 'signed')).resolves.toBe('signed');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up once the transaction itself would have expired', async () => {
    const pending = askWallet(() => new Promise<string>(() => {}));
    const outcome = expect(pending).rejects.toBeInstanceOf(WalletTimeoutError);
    await vi.advanceTimersByTimeAsync(WALLET_SIGN_TIMEOUT_MS);
    await outcome;
  });

  it('turns a refusal into an Error', async () => {
    await expect(
      askWallet(() => Promise.reject({ code: -4, message: 'no' })),
    ).rejects.toBeInstanceOf(WalletRejectedError);
  });
});

describe('humaniseError for wallet failures', () => {
  it('translates a refusal and a timeout', () => {
    for (const err of [new WalletRejectedError(), new WalletTimeoutError()]) {
      const texts = ['en', 'fr', 'sw', 'yo'].map((locale) =>
        humaniseError(err, undefined, locale),
      );
      expect(new Set(texts).size).toBe(4);
    }
  });

  it('does not mistake a network rejection for a refusal', () => {
    const err = new Error('Transaction rejected: "txBadSeq"');
    expect(humaniseError(err)).toBe(err.message);
  });
});
