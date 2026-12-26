import type { ErrorEvent } from '@sentry/browser';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { errorReportUrl, scrubSentryEvent } from './error-reporting';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('scrubSentryEvent', () => {
  it('attaches the build commit without replacing existing tags', () => {
    vi.stubEnv('APP_COMMIT', 'abcdef1');

    const event = {
      type: undefined,
      tags: { feature: 'checkout' },
    } as ErrorEvent;

    expect(scrubSentryEvent(event)?.tags).toEqual({
      feature: 'checkout',
      app_commit: 'abcdef1',
    });
  });

  describe('errorReportUrl', () => {
    it('creates a prefilled report with a safe reference and privacy guidance', () => {
      const url = new URL(errorReportUrl('digest-123'));
      const body = url.searchParams.get('body') ?? '';
      expect(url.searchParams.get('title')).toBe('Report an app error');
      expect(body).toContain('Reference: digest-123');
      expect(body).toContain('Do not include patient names');
      expect(body).not.toContain('exception message');
    });

    it('does not place arbitrary error text in the report', () => {
      const body = new URL(
        errorReportUrl('digest\npatient-name'),
      ).searchParams.get('body');
      expect(body).not.toContain('patient-name');
      expect(body).not.toContain('Reference:');
    });
  });

  it('leaves commit tags out when the build has no commit', () => {
    vi.stubEnv('APP_COMMIT', '');

    const event = {
      type: undefined,
      tags: { feature: 'checkout' },
    } as ErrorEvent;

    expect(scrubSentryEvent(event)?.tags).toEqual({ feature: 'checkout' });
  });
});
