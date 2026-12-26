import { parseCspReports, type CspViolation } from '@/lib/csp-report';

/**
 * Collects Content-Security-Policy violations (#508).
 *
 * Browsers post here in both phases: while the policy is report-only, to show
 * what enforcing it would break, and afterwards, to show what it is stopping.
 * Each distinct violation is written to the server log once, as one line of
 * JSON, already reduced to non-identifying fields by `parseCspReports`.
 *
 * The endpoint is public by nature, so it is deliberately cheap: bodies are
 * capped, nothing is stored, and a repeated violation is not logged again by
 * the same server instance. Always answers 204: a browser does nothing with
 * an error, and a caller probing the endpoint learns nothing from one.
 */

/** Well above a real batch of reports, well below an abusive body. */
const MAX_BODY_BYTES = 64 * 1024;

/** Distinct violations remembered per instance; cleared when it fills up. */
const MAX_REMEMBERED = 500;
const logged = new Set<string>();

async function readCapped(request: Request): Promise<string | null> {
  if (!request.body) return null;
  // Counted while reading: Content-Length is optional and chosen by the caller.
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function log(violation: CspViolation): void {
  const line = JSON.stringify(violation);
  if (logged.has(line)) return;
  if (logged.size >= MAX_REMEMBERED) logged.clear();
  logged.add(line);
  console.warn(`[csp-violation] ${line}`);
}

export async function POST(request: Request): Promise<Response> {
  try {
    const body = await readCapped(request);
    if (body) parseCspReports(JSON.parse(body)).forEach(log);
  } catch {
    // Not JSON, or the client hung up. Neither is worth an error.
  }
  return new Response(null, { status: 204 });
}
