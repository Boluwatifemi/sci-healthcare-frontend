import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { contentSecurityPolicy } from '@/lib/csp';

const ENFORCED = 'content-security-policy';

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('CSP_POLICY', contentSecurityPolicy({}));
  vi.stubEnv('CSP_HEADER_NAME', 'Content-Security-Policy');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function respond(headers: Record<string, string> = {}) {
  const { proxy } = await import('./proxy');
  return proxy(new NextRequest('https://app.test/my', { headers }));
}

function nonceOf(policy: string | null): string | undefined {
  return /script-src [^;]*'nonce-([^']+)'/.exec(policy ?? '')?.[1];
}

describe('proxy (#508)', () => {
  it('sends a policy with a fresh 128-bit nonce on every response', async () => {
    const first = nonceOf((await respond()).headers.get(ENFORCED));
    const second = nonceOf((await respond()).headers.get(ENFORCED));
    expect(Buffer.from(first!, 'base64')).toHaveLength(16);
    expect(second).not.toBe(first);
  });

  it('gives Next the same policy, so its scripts carry the nonce', async () => {
    const response = await respond();
    // How NextResponse.next({ request }) hands headers to the renderer.
    expect(response.headers.get(`x-middleware-request-${ENFORCED}`)).toBe(
      response.headers.get(ENFORCED),
    );
  });

  it('ignores a policy sent by the client', async () => {
    const response = await respond({
      [ENFORCED]: "script-src 'nonce-chosen'",
      [`${ENFORCED}-report-only`]: "script-src 'nonce-chosen'",
    });
    expect(JSON.stringify([...response.headers])).not.toContain('chosen');
  });

  it('declares where violations are reported', async () => {
    expect((await respond()).headers.get('reporting-endpoints')).toBe(
      'csp="/api/csp-report"',
    );
  });
});
