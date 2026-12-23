/**
 * Web Crypto, or a reason there is none (#511).
 *
 * `crypto.subtle` is missing in old browsers and on any page served over plain
 * http. Patient references and keys depend on it, and there is no safe
 * fallback, so the caller stops with a sentence instead of "Cannot read
 * properties of undefined".
 */
export class CryptoUnavailableError extends Error {
  constructor() {
    super(
      'This browser cannot protect patient details on this page, so nothing ' +
        'was sent. Open the app over https in an up-to-date browser.',
    );
    this.name = 'CryptoUnavailableError';
  }
}

export function subtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle as SubtleCrypto | undefined;
  if (!subtle) throw new CryptoUnavailableError();
  return subtle;
}
