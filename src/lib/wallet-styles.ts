/**
 * Lets the wallet kit style its modal without 'unsafe-inline' (#508).
 *
 * The kit's stylesheet library (Twind) writes rules through the CSSOM, which
 * a CSP does not restrict — but it first needs a `<style>` element, and it
 * creates one without a nonce, which the policy refuses. It looks for
 * `style[data-library]` before creating its own, so that element is put in the
 * document here, carrying the page's nonce.
 *
 * The nonce is read back from a script Next already stamped. Browsers hide it
 * from attribute selectors but expose it as a property to scripts that are
 * already running, which is no help to injected markup.
 */
export function prepareWalletStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.querySelector('style[data-library]')) return;
  const style = document.createElement('style');
  style.dataset.library = '';
  const nonce =
    document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce;
  if (nonce) style.nonce = nonce;
  document.head.prepend(style);
}
