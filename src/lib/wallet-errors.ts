/**
 * What a wallet can do instead of signing (#510).
 *
 * The wallet kit rejects with plain objects (`{ code, message }`), not with
 * `Error`s, so `String(err)` on one shows the user "[object Object]". Every
 * wallet call goes through `askWallet`, which turns whatever came back into
 * an `Error` the rest of the app can classify and put into words
 * (`humaniseError`).
 */

/** The user, or the wallet on their behalf, said no. Nothing was signed. */
export class WalletRejectedError extends Error {
  constructor() {
    super('You declined the request in your wallet. Nothing was sent.');
    this.name = 'WalletRejectedError';
  }
}

/** The wallet never answered: a popup left open, or a locked extension. */
export class WalletTimeoutError extends Error {
  constructor() {
    super(
      'Your wallet did not answer in time, so nothing was sent. Open the ' +
        'wallet, then try again.',
    );
    this.name = 'WalletTimeoutError';
  }
}

/**
 * How long to wait for a signature. Transactions are built to expire after
 * 180 seconds, so a signature that arrives later could not be used anyway,
 * and without a limit the button stays on "Signing…" for good. Giving up is
 * safe: the app submits only after the wallet answers, so a late signature
 * goes nowhere.
 */
export const WALLET_SIGN_TIMEOUT_MS = 180_000;

/** SEP-43's "user rejected" code, which Freighter and the kit both use. */
const USER_REJECTED_CODE = -4;

/**
 * The text of anything thrown, including the kit's plain objects. Falls back
 * to a sentence rather than to "[object Object]".
 */
export function errorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object') {
    const { message } = err as { message?: unknown };
    if (typeof message === 'string' && message) return message;
    return 'Something went wrong. Try again.';
  }
  return String(err);
}

/** Turns whatever a wallet rejected with into an `Error`. */
export function toWalletError(err: unknown): Error {
  if (err instanceof WalletRejectedError || err instanceof WalletTimeoutError)
    return err;
  const code =
    err && typeof err === 'object' ? (err as { code?: unknown }).code : null;
  const message = errorText(err);
  if (
    code === USER_REJECTED_CODE ||
    // WebAuthn's only word for "the passkey prompt was dismissed".
    (err instanceof Error && err.name === 'NotAllowedError') ||
    /\b(reject|declin|denied|deny|cancel)/i.test(message)
  ) {
    return new WalletRejectedError();
  }
  return err instanceof Error ? err : new Error(message);
}

/** Runs one wallet request with a deadline and `Error`-shaped failures. */
export async function askWallet<T>(
  request: () => Promise<T>,
  timeoutMs = WALLET_SIGN_TIMEOUT_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new WalletTimeoutError()), timeoutMs);
      }),
    ]);
  } catch (err) {
    throw toWalletError(err);
  } finally {
    clearTimeout(timer);
  }
}
