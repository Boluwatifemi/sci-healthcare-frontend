/**
 * CSRF protection for browser mutation requests (#577).
 *
 * The app has no cookie-authenticated server endpoints of its own: contract
 * writes are signed in the wallet and submitted to Soroban RPC or Horizon,
 * and SEP-24/SEP-7 flows talk to anchors. Even so, every state-changing
 * request goes through this helper so the rule is enforced in one place:
 *
 * - same-origin mutations carry a double-submit CSRF token in
 *   `X-CSRF-Token` and a matching `sci-csrf` cookie;
 * - cross-origin mutations never receive the token and always omit ambient
 *   credentials, so a third-party page cannot ride a session cookie;
 * - safe methods (`GET`, `HEAD`, `OPTIONS`) pass through untouched.
 */

export const CSRF_COOKIE = 'sci-csrf';
export const CSRF_HEADER = 'x-csrf-token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** A random token that is safe to put in a cookie and a header. */
export function createCsrfToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|;\\s*)${escaped}=([^;]*)`).exec(
      document.cookie,
    );
    return match?.[1] ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

/** The current double-submit token, creating the cookie when it is missing. */
export function getCsrfToken(): string {
  const existing = readCookie(CSRF_COOKIE);
  if (existing && /^[0-9a-f]{32,}$/i.test(existing)) return existing;
  const token = createCsrfToken();
  if (typeof document !== 'undefined') {
    try {
      const secure =
        typeof window !== 'undefined' && window.location.protocol === 'https:'
          ? '; Secure'
          : '';
      document.cookie = `${CSRF_COOKIE}=${token}; Path=/; SameSite=Strict${secure}`;
    } catch {
      // Cookies unavailable: callers still work, the request just has no token.
    }
  }
  return token;
}

/** Headers for a same-origin state-changing request. */
export function csrfHeaders(): Record<string, string> {
  return { [CSRF_HEADER]: getCsrfToken() };
}

export function isSafeMethod(method: string | undefined): boolean {
  return SAFE_METHODS.has((method ?? 'GET').toUpperCase());
}

function requestUrl(input: RequestInfo | URL): URL | null {
  try {
    const raw =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const base =
      typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    return new URL(raw, base);
  } catch {
    return null;
  }
}

export function isSameOriginRequest(input: RequestInfo | URL): boolean {
  if (typeof window === 'undefined') {
    const raw =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    return !/^[a-z][a-z0-9+.-]*:/i.test(raw);
  }
  const url = requestUrl(input);
  if (!url) return false;
  if (!/^https?:$/.test(url.protocol)) return false;
  return url.origin === window.location.origin;
}

/**
 * `fetch` wrapper that applies the CSRF rule to every mutation.
 *
 * Same-origin mutations send the double-submit token. Cross-origin mutations
 * explicitly omit cookies and never include the token. Safe reads are sent as
 * given.
 */
export async function csrfFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  if (isSafeMethod(init?.method)) return fetch(input, init);

  if (isSameOriginRequest(input)) {
    const headers = new Headers(init?.headers);
    headers.set(CSRF_HEADER, getCsrfToken());
    return fetch(input, {
      ...init,
      headers,
      credentials: init?.credentials ?? 'same-origin',
    });
  }

  const headers = new Headers(init?.headers);
  headers.delete(CSRF_HEADER);
  return fetch(input, {
    ...init,
    headers,
    credentials: 'omit',
  });
}
