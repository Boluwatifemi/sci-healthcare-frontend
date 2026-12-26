// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CSRF_COOKIE,
  CSRF_HEADER,
  csrfFetch,
  csrfHeaders,
  getCsrfToken,
  isSafeMethod,
} from './csrf';

afterEach(() => {
  document.cookie = `${CSRF_COOKIE}=; Max-Age=0; Path=/`;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('csrf', () => {
  it('creates and reuses one double-submit token', () => {
    const first = getCsrfToken();
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(getCsrfToken()).toBe(first);
    expect(csrfHeaders()).toEqual({ [CSRF_HEADER]: first });
  });

  it('recognises safe methods', () => {
    expect(isSafeMethod('GET')).toBe(true);
    expect(isSafeMethod('post')).toBe(false);
  });

  it('adds the token to same-origin mutations', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);

    await csrfFetch('/api/thing', { method: 'POST', body: '{}' });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get(CSRF_HEADER)).toBe(getCsrfToken());
    expect(init.credentials).toBe('same-origin');
  });

  it('never sends the token to another origin and omits credentials', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);

    await csrfFetch('https://anchor.example/withdraw', {
      method: 'POST',
      headers: { [CSRF_HEADER]: 'should-not-leak' },
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get(CSRF_HEADER)).toBeNull();
    expect(init.credentials).toBe('omit');
  });
});
