import { NextResponse, type NextRequest } from 'next/server';

import { CSP_NONCE_PLACEHOLDER, REPORTING_ENDPOINTS } from '@/lib/csp';

/**
 * Sends the Content-Security-Policy with a fresh nonce per request (#508).
 *
 * The policy is built once, in `next.config.ts`, and inlined here: the
 * `NEXT_PUBLIC_*` values it is made from only have to exist at build time, so
 * reading them from the server's runtime environment could produce a policy
 * that does not match the bundle. The other security headers do not vary by
 * request and stay in `next.config.ts`.
 *
 * The policy is set on the *request* as well because that is where Next looks
 * for the nonce to put on its own scripts.
 */

const POLICY = process.env.CSP_POLICY ?? '';
const HEADER =
  process.env.CSP_HEADER_NAME ?? 'Content-Security-Policy-Report-Only';

/** 128 random bits, base64: the minimum the CSP specification asks for. */
function createNonce(): string {
  return btoa(
    String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))),
  );
}

export function proxy(request: NextRequest): NextResponse {
  const policy = POLICY.replaceAll(CSP_NONCE_PLACEHOLDER, createNonce());

  const headers = new Headers(request.headers);
  // A client must not be able to choose the nonce by sending its own policy.
  headers.delete('Content-Security-Policy');
  headers.delete('Content-Security-Policy-Report-Only');
  headers.set(HEADER, policy);

  const response = NextResponse.next({ request: { headers } });
  response.headers.set(HEADER, policy);
  response.headers.set('Reporting-Endpoints', REPORTING_ENDPOINTS);
  return response;
}

export const config = {
  // Hashed build output and icons are not documents, so they need no policy.
  matcher: '/((?!_next/static|_next/image|icons/).*)',
};
