import { normalizePath } from './analytics';

/**
 * Reading CSP violation reports (#508).
 *
 * A browser's report names the full page URL, the referrer, the full blocked
 * URL and sometimes a sample of the offending source. A page URL here carries
 * a voucher id or a clinic address, so a report is reduced to what is needed
 * to fix the policy before it is logged: which directive, which origin, which
 * kind of page, and where in our own bundle. Everything else is dropped, not
 * redacted — unknown fields never reach the log.
 */

export type CspViolation = {
  directive: string;
  /** Origin of the refused resource, or a keyword such as `inline`. */
  blocked: string;
  /** Route pattern, e.g. `/vouchers/[id]`. */
  page: string;
  /** Script that triggered it: origin and path, with no query string. */
  source: string;
  line: number | null;
  disposition: 'enforce' | 'report' | 'unknown';
};

/** One request may carry several reports; more than this is noise. */
export const MAX_REPORTS_PER_REQUEST = 20;

type Fields = Record<string, unknown>;

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/**
 * The origin of a blocked URL, or the keyword browsers send in its place
 * (`inline`, `eval`, `trusted-types-sink`, `data`). Anything else is unknown
 * rather than copied, so free text cannot be written to the log.
 */
function blockedOrigin(value: string): string {
  if (/^[a-z][a-z-]{0,39}$/.test(value)) return value;
  const url = parseUrl(value);
  if (!url) return 'unknown';
  return url.origin === 'null' ? url.protocol.replace(':', '') : url.origin;
}

/**
 * The route pattern of a page. Ids and addresses become `[id]`/`[address]`;
 * a path that still holds anything but lowercase words is not one of the
 * app's routes, so it is not repeated.
 */
function pagePattern(value: string): string {
  const url = parseUrl(value);
  const pattern = url ? normalizePath(url.pathname) : '';
  return /^\/[a-z/[\]-]{0,60}$/.test(pattern) ? pattern : 'unknown';
}

function sourceFile(value: string): string {
  const url = parseUrl(value);
  if (!url || url.origin === 'null') return '';
  // Only build output has a path worth keeping; a page's own URL is data.
  return /^\/_next\/static\/[\w./~-]{1,120}$/.test(url.pathname)
    ? `${url.origin}${url.pathname}`
    : url.origin;
}

function toViolation(body: Fields): CspViolation | null {
  // `effectiveDirective` in the Reporting API, hyphenated in `report-uri`.
  const directive = text(
    body.effectiveDirective ??
      body['effective-directive'] ??
      body['violated-directive'],
  ).split(' ')[0]!;
  if (!/^[a-z][a-z-]{0,39}$/.test(directive)) return null;

  const line = body.lineNumber ?? body['line-number'];
  const disposition = body.disposition;
  return {
    directive,
    blocked: blockedOrigin(text(body.blockedURL ?? body['blocked-uri'])),
    page: pagePattern(text(body.documentURL ?? body['document-uri'])),
    source: sourceFile(text(body.sourceFile ?? body['source-file'])),
    line: typeof line === 'number' && Number.isInteger(line) ? line : null,
    disposition:
      disposition === 'enforce' || disposition === 'report'
        ? disposition
        : 'unknown',
  };
}

/**
 * The violations in a request body, in either format: the Reporting API's
 * array of `{ type, body }`, or the single `{ "csp-report": … }` object that
 * `report-uri` sends. Anything unrecognised yields nothing.
 */
export function parseCspReports(payload: unknown): CspViolation[] {
  const bodies: unknown[] = Array.isArray(payload)
    ? payload
        .filter(isFields)
        .filter((report) => report.type === 'csp-violation')
        .map((report) => report.body)
    : isFields(payload)
      ? [payload['csp-report']]
      : [];

  return bodies
    .slice(0, MAX_REPORTS_PER_REQUEST)
    .filter(isFields)
    .map(toViolation)
    .filter((violation) => violation !== null);
}
