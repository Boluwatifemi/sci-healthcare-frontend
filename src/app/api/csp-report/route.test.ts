import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let POST: (request: Request) => Promise<Response>;

function post(body: string) {
  return POST(
    new Request('https://app.test/api/csp-report', { method: 'POST', body }),
  );
}

const REPORT = JSON.stringify({
  'csp-report': {
    'document-uri': 'https://app.test/my',
    'violated-directive': 'img-src',
    'blocked-uri': 'https://evil.test/a.png',
  },
});

beforeEach(async () => {
  // A fresh module per test: the route remembers what it has logged.
  vi.resetModules();
  ({ POST } = await import('./route'));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /api/csp-report (#508)', () => {
  it('logs a distinct violation once', async () => {
    expect((await post(REPORT)).status).toBe(204);
    await post(REPORT);
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining('"directive":"img-src"'),
    );
  });

  it('answers 204 and logs nothing for junk, empty and oversized bodies', async () => {
    const oversized = JSON.stringify({
      ...JSON.parse(REPORT),
      padding: 'x'.repeat(70_000),
    });
    for (const body of ['not json', '', oversized]) {
      expect((await post(body)).status).toBe(204);
    }
    expect(console.warn).not.toHaveBeenCalled();
  });
});
