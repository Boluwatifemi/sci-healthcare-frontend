/**
 * Trusted Types support for the app's own DOM sinks (#147).
 *
 * The CSP (`src/lib/csp.ts`) sends `require-trusted-types-for 'script'` and
 * allowlists exactly one policy, `sci-healthcare`. Browsers that do not
 * implement Trusted Types simply expose no `window.trustedTypes`, and every
 * helper here degrades to returning the plain string.
 *
 * Two policies are used, both allowlisted by the CSP:
 *
 * - `sci-healthcare` (named): the app's own sinks, currently the service
 *   worker registration.
 * - `default`: the framework's script loader assigns `script.src` for route
 *   chunks and `next/script`, which is a `TrustedScriptURL` sink. A default
 *   policy is the only way to keep the framework working under enforcement.
 *   `createScriptURL` is limited to this origin and the analytics origin the
 *   CSP already allows. `createHTML` accepts an exact list of constant
 *   strings that Leaflet writes (#508) and refuses everything else, and there
 *   is no `createScript` — so `innerHTML`, `insertAdjacentHTML`, `eval`,
 *   `new Function` and `document.write` still throw under enforcement for
 *   any string an attacker could influence. That is the part of Trusted
 *   Types that stops XSS.
 */

export const TRUSTED_TYPES_POLICY = 'sci-healthcare';

/** Tile credit shown on the map, required by OpenStreetMap's licence. */
export const MAP_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/**
 * Every string Leaflet assigns to `innerHTML` for the features the map uses
 * (#508): two probes for SVG and VML support as the module loads, the empty
 * attribution, the attribution itself, zoom in, zoom out and the popup's close
 * button. Compared as whole strings, so nothing that came
 * from the API or a visitor can match. A Leaflet upgrade that rewords one
 * shows up as a violation in `tests/e2e/security-headers.spec.ts`.
 */
const TRUSTED_MARKUP: ReadonlySet<string> = new Set([
  '<svg/>',
  '<v:shape adj="1"/>',
  '',
  MAP_ATTRIBUTION,
  '<span aria-hidden="true">+</span>',
  '<span aria-hidden="true">&#x2212;</span>',
  '<span aria-hidden="true">&#215;</span>',
]);

type TrustedTypePolicyLike = {
  createScriptURL(input: string): unknown;
};

type TrustedTypesLike = {
  createPolicy(
    name: string,
    rules: {
      createScriptURL?: (input: string) => string;
      createHTML?: (input: string) => string | null;
    },
  ): TrustedTypePolicyLike;
};

function factory(): TrustedTypesLike | null {
  if (typeof window === 'undefined') return null;
  const windowWithTrustedTypes = window as unknown as {
    trustedTypes?: TrustedTypesLike;
  };
  return windowWithTrustedTypes.trustedTypes ?? null;
}

let cached: TrustedTypePolicyLike | null | undefined;

function policy(): TrustedTypePolicyLike | null {
  if (cached !== undefined) return cached;
  const trustedTypes = factory();
  if (!trustedTypes) {
    cached = null;
    return cached;
  }
  try {
    cached = trustedTypes.createPolicy(TRUSTED_TYPES_POLICY, {
      createScriptURL(input: string): string {
        const resolved = new URL(input, window.location.href);
        if (resolved.origin !== window.location.origin) {
          throw new TypeError(
            `Refusing a cross-origin script URL: ${resolved.origin}`,
          );
        }
        return input;
      },
    });
  } catch {
    // The policy already exists (hot reload) or the browser refused it. A
    // plain string is still correct where Trusted Types are not enforced.
    cached = null;
  }
  return cached;
}

/**
 * A `TrustedScriptURL` for a same-origin script (the service worker), or the
 * input unchanged when Trusted Types are unavailable.
 */
export function sameOriginScriptUrl(url: string): string {
  const active = policy();
  if (!active) return url;
  return active.createScriptURL(url) as string;
}

/** Origins a script may be loaded from, matching the CSP's `script-src`. */
function isAllowedScriptOrigin(url: URL): boolean {
  return (
    url.origin === window.location.origin ||
    url.origin === 'https://plausible.io'
  );
}

/**
 * Installs the `default` Trusted Types policy. Must run before any framework
 * code assigns a script URL; `instrumentation-client.ts` calls it on the
 * client entry, before React hydrates. Without Trusted Types (or when the
 * policy was already created) this is a no-op.
 */
export function installTrustedTypesDefaultPolicy(): void {
  if (typeof window === 'undefined') return;
  const trustedTypes = factory();
  if (!trustedTypes) return;
  const existing = (window as unknown as { __sciTrustedTypesDefault?: boolean })
    .__sciTrustedTypesDefault;
  if (existing) return;
  try {
    trustedTypes.createPolicy('default', {
      createScriptURL(input: string): string {
        const resolved = new URL(input, window.location.href);
        if (!isAllowedScriptOrigin(resolved)) {
          throw new TypeError(
            `Refusing a script from ${resolved.origin}: not allowed by the policy`,
          );
        }
        return input;
      },
      // Returning null reports the string (and blocks it under enforcement).
      // Throwing here would break the caller in the report-only phase too.
      createHTML(input: string): string | null {
        return TRUSTED_MARKUP.has(input) ? input : null;
      },
    });
    (
      window as unknown as { __sciTrustedTypesDefault?: boolean }
    ).__sciTrustedTypesDefault = true;
  } catch {
    // The CSP does not allow the default policy (older build) or it already
    // exists; either way the page keeps working where TT is report-only.
  }
}
