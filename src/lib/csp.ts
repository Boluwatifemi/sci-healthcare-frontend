/**
 * Content-Security-Policy for the web app (#73, #147, #508).
 *
 * A pure function of the build environment so it can be unit-tested in Node
 * (`src/lib/csp.test.ts`). `next.config.ts` builds the policy once, with
 * `CSP_NONCE_PLACEHOLDER` where the nonce goes, and `src/proxy.ts` fills in a
 * fresh nonce per request. Nothing here touches the DOM, the filesystem or
 * `process.env` directly.
 *
 * Nonces instead of 'unsafe-inline' (#508)
 * ----------------------------------------
 * Next's hydration payload is an inline script, and the wallet kit injects a
 * `<style>` element, so both used to need 'unsafe-inline' — which also lets an
 * injected inline script run. Each response now carries a random nonce that
 * Next stamps on its own scripts, and nothing else inline runs. This costs no
 * static rendering: the root layout reads the locale cookie (#277), so every
 * document was already rendered per request. The offline shell (#74) keeps
 * working because the service worker caches a document together with its
 * headers, so a cached page still matches its own nonce.
 *
 * Trusted Types (#147)
 * --------------------
 * `script-src` limits which scripts may load, but says nothing about the DOM
 * APIs that turn strings into script: `Element.innerHTML`, `insertAdjacentHTML`,
 * `eval`, `new Function`, `document.write`, `Range.createContextualFragment`
 * and script/URL assignment. Trusted Types makes those sinks accept only a
 * `TrustedHTML`/`TrustedScript`/`TrustedScriptURL` created by an allowlisted
 * policy, which removes the whole "inject a string that becomes script" class
 * of XSS — the highest-value bug in an app that signs transactions.
 *
 * The directive ships in the same policy as the rest: report-only by default
 * (so a deployment can be exercised with real wallets and violations are
 * reported without blocking anything), enforcing when `CSP_ENFORCE=1` is set
 * at build time. The app's own code has no unsafe DOM sinks: the pre-paint
 * theme script is served as a static file (`public/theme-init.js`). Leaflet
 * does write a few constant strings through `innerHTML`; the `default` policy
 * lets exactly those through (see trusted-types.ts). `trusted-types` names the
 * policies this page may create, and every wallet runs in its own document
 * (extension world or popup) and is therefore outside this policy.
 */

import { parseSep24Anchors } from './sep24-config';
import { TRUSTED_TYPES_POLICY } from './trusted-types';
import { WALLET_INSTALL_ORIGINS } from './wallet-guidance';

export type CspEnv = Record<string, string | undefined>;

export { TRUSTED_TYPES_POLICY };

/** Stands in for the nonce in the policy built by `next.config.ts` (#508). */
export const CSP_NONCE_PLACEHOLDER = '__CSP_NONCE__';

/** Where browsers post violations (`src/app/api/csp-report/route.ts`, #508). */
export const CSP_REPORT_PATH = '/api/csp-report';

/** Name tying `report-to` in the policy to the `Reporting-Endpoints` header. */
const CSP_REPORT_GROUP = 'csp';

/** Declares the group above; sent beside the policy. */
export const REPORTING_ENDPOINTS = `${CSP_REPORT_GROUP}="${CSP_REPORT_PATH}"`;

/** `https://host` for an absolute URL, or null when it is missing/unusable. */
function originOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/** Horizon, read directly for account state and spendable XLM. */
function horizonOrigin(network: string): string {
  if (network === 'public') return 'https://horizon.stellar.org';
  if (network === 'futurenet') return 'https://horizon-futurenet.stellar.org';
  return 'https://horizon-testnet.stellar.org';
}

/**
 * The wallet endpoints a user can actually reach from this page.
 *
 * Freighter, Rabet, LOBSTR, Hana, Klever, OneKey, Bitget, Cactus and D'CENT
 * are browser extensions: their scripts are injected into an isolated world
 * and are not subject to this policy at all. Albedo and xBull open a popup
 * and hand it the request — Albedo over XHR to `albedo.link`, xBull over
 * `postMessage` to `wallet.xbull.app` — so both hosts have to be allowed to
 * connect. `stellar.creit.tech` serves the wallet icons in the kit's own
 * selection modal, except OneKey's and Scopuly's, which the kit loads from
 * those wallets' own hosts (#508).
 */
const WALLETS = {
  albedo: 'https://albedo.link',
  xbull: 'https://wallet.xbull.app',
  icons: 'https://stellar.creit.tech',
  oneKeyIcon: 'https://uni.onekey-asset.com',
  scopulyIcon: 'https://scopuly.com',
};

/**
 * WalletConnect / Reown AppKit (#163), only when the build configured a
 * project id. The pairing relay is a WebSocket; the rest are the verify,
 * explorer and wallet-icon endpoints AppKit reaches while the user picks a
 * mobile wallet.
 */
const WALLET_CONNECT = {
  relay: 'https://relay.walletconnect.com',
  relaySocket: 'wss://relay.walletconnect.com',
  verify: 'https://verify.walletconnect.com',
  explorer: 'https://explorer-api.walletconnect.com',
  pulse: 'https://pulse.walletconnect.org',
  web3modal: 'https://api.web3modal.com',
  reownApi: 'https://api.web3modal.org',
  icons: 'https://walletconnect.com',
  assets: 'https://assets.reown.com',
  fonts: 'https://fonts.reown.com',
} as const;

/** OpenStreetMap raster tiles, requested only when the map view is opened. */
const MAP_TILES = 'https://tile.openstreetmap.org';

/**
 * Exchange rates for the optional local-currency estimate (#132), requested
 * at most once a day and only after a visitor picks a currency. Kept in sync
 * with `FX_RATES_ORIGIN` in `local-currency.ts` (asserted in csp.test.ts).
 */
const FX_RATES = 'https://open.er-api.com';

/**
 * Builds the policy string.
 *
 * `isDev` is passed rather than read from `process.env.NODE_ENV` so the
 * development-only allowances (`'unsafe-eval'`, inline styles for the error
 * overlay, `ws:`) are assertable too.
 */
export function contentSecurityPolicy(
  env: CspEnv,
  isDev = false,
  nonce = CSP_NONCE_PLACEHOLDER,
): string {
  const network = env.NEXT_PUBLIC_STELLAR_NETWORK ?? 'testnet';
  const api = originOf(env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8080');
  const rpc = originOf(env.NEXT_PUBLIC_SOROBAN_RPC_URL);
  // Empty DSN disables error reporting entirely; then no origin is allowed.
  const sentry = originOf(env.NEXT_PUBLIC_SENTRY_DSN);
  // Empty domain disables analytics entirely; the script never loads.
  const plausible = env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN
    ? 'https://plausible.io'
    : null;
  const walletConnectEnabled = Boolean(
    env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID?.trim(),
  );
  // SEP-24 anchors (#196): the interactive flow talks to the anchor's own
  // TRANSFER_SERVER_SEP0024, and stellar.toml discovery is read from the bare
  // domain, so both the anchor and its subdomains have to be reachable.
  // Malformed config is reported by the build validator in next.config.ts;
  // here it simply grants nothing, so a broken value cannot widen the policy.
  let anchorOrigins: string[] = [];
  try {
    anchorOrigins = parseSep24Anchors(env.NEXT_PUBLIC_SEP24_ANCHORS).flatMap(
      ({ domain }) => [`https://${domain}`, `https://*.${domain}`],
    );
  } catch {
    anchorOrigins = [];
  }

  const directives: Record<string, (string | false | null | undefined)[]> = {
    'default-src': ["'self'"],
    // No <base> rewriting, no plugins, no framing, no cross-origin form posts.
    'base-uri': ["'self'"],
    'object-src': ["'none'"],
    'frame-ancestors': ["'none'"],
    'form-action': ["'self'"],
    // Inline scripts need this response's nonce, which Next puts on its
    // hydration payload. External scripts are restricted to 'self' and
    // Plausible. Dev additionally needs 'unsafe-eval' for the HMR runtime.
    'script-src': [
      "'self'",
      `'nonce-${nonce}'`,
      plausible,
      isDev && "'unsafe-eval'",
    ],
    // Trusted Types (#147): the DOM sinks behind script-src's blind spot.
    // `trusted-types` limits policy creation to this app's own policy;
    // `require-trusted-types-for 'script'` is what turns string sinks into
    // TypeError/securitypolicyviolation. In a report-only policy both are
    // observed and reported, never enforced — which is the rollout state.
    // `default` is the framework's script loader (see trusted-types.ts);
    // `sci-healthcare` is the app's own policy. WalletConnect's modal renders
    // with Lit, which creates a policy of its own. Nothing else may be created.
    'trusted-types': [
      'default',
      TRUSTED_TYPES_POLICY,
      walletConnectEnabled && 'lit-html',
      "'allow-duplicates'",
    ],
    'require-trusted-types-for': ["'script'"],
    // Tailwind ships a stylesheet, and the wallet kit's <style> element gets
    // the nonce (see wallet-styles.ts). Leaflet and React position elements
    // through the CSSOM (`element.style`), which this directive does not
    // cover, so no style needs 'unsafe-inline' — with one exception: the
    // WalletConnect modal writes <style> elements it has no nonce hook for,
    // so builds that configure it keep the allowance, for styles only. A
    // nonce would make browsers ignore 'unsafe-inline', hence one or the other.
    'style-src': [
      "'self'",
      isDev || walletConnectEnabled ? "'unsafe-inline'" : `'nonce-${nonce}'`,
    ],
    'img-src': [
      "'self'",
      'data:',
      'blob:',
      MAP_TILES,
      WALLETS.icons,
      WALLETS.oneKeyIcon,
      WALLETS.scopulyIcon,
      walletConnectEnabled && WALLET_CONNECT.icons,
      walletConnectEnabled && WALLET_CONNECT.explorer,
      walletConnectEnabled && WALLET_CONNECT.assets,
      walletConnectEnabled && WALLET_CONNECT.web3modal,
    ],
    'font-src': [
      "'self'",
      'data:',
      walletConnectEnabled && WALLET_CONNECT.fonts,
    ],
    // Every fetch, EventSource and contract read/write the app performs.
    'connect-src': [
      "'self'",
      api,
      rpc,
      horizonOrigin(network),
      WALLETS.albedo,
      WALLETS.xbull,
      // Install pages the no-wallet guidance links to (#317). Nothing is
      // fetched from these hosts; they are listed so a recommendation can
      // never send a visitor somewhere this build does not already trust.
      ...WALLET_INSTALL_ORIGINS,
      plausible,
      sentry,
      FX_RATES,
      walletConnectEnabled && WALLET_CONNECT.relay,
      walletConnectEnabled && WALLET_CONNECT.relaySocket,
      walletConnectEnabled && WALLET_CONNECT.verify,
      walletConnectEnabled && WALLET_CONNECT.explorer,
      walletConnectEnabled && WALLET_CONNECT.pulse,
      walletConnectEnabled && WALLET_CONNECT.web3modal,
      walletConnectEnabled && WALLET_CONNECT.reownApi,
      ...anchorOrigins,
      isDev && 'ws:',
    ],
    // Wallet signing happens in a popup (window.open), never an iframe, so
    // only this app's own frames are allowed. WalletConnect's Verify screen
    // is the one exception: AppKit embeds it while a mobile wallet pairs.
    'frame-src': ["'self'", walletConnectEnabled && WALLET_CONNECT.verify],
    'worker-src': ["'self'"],
    'manifest-src': ["'self'"],
    // Violations are posted to this app, in both phases (#508). `report-to` is
    // the current mechanism; browsers without it fall back to `report-uri`,
    // and the others ignore that one.
    'report-uri': [CSP_REPORT_PATH],
    'report-to': [CSP_REPORT_GROUP],
  };

  return Object.entries(directives)
    .map(([name, values]) => {
      const allowed = values.filter((value): value is string => Boolean(value));
      return `${name} ${allowed.join(' ')}`;
    })
    .join('; ');
}

/** Header the policy is sent under: report-only until `CSP_ENFORCE=1`. */
export function contentSecurityPolicyHeaderName(env: CspEnv): string {
  return env.CSP_ENFORCE
    ? 'Content-Security-Policy'
    : 'Content-Security-Policy-Report-Only';
}
