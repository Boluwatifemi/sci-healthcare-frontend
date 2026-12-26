// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({ init: vi.fn(), captureException: vi.fn() }));
const flags = vi.hoisted(() => ({ errorReporting: true }));
vi.mock('@sentry/browser', () => sdk);
vi.mock('./error-reporting', () => ({ scrubSentryEvent: vi.fn() }));
vi.mock('./config', () => ({
  config: {
    flags,
    sentryDsn: 'https://key@sentry.example.com/1',
    network: 'testnet',
  },
}));

beforeEach(() => {
  // The module keeps the loaded SDK, so each test starts from a fresh one.
  vi.resetModules();
  vi.clearAllMocks();
  flags.errorReporting = true;
});

describe('error reporting', () => {
  it('never loads the SDK when reporting is not configured', async () => {
    flags.errorReporting = false;
    const { reportError, startErrorReporting } = await import('./sentry');
    startErrorReporting();
    reportError(new Error('ignored'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sdk.init).not.toHaveBeenCalled();
    expect(sdk.captureException).not.toHaveBeenCalled();
  });

  it('initialises once, before the first report', async () => {
    const { reportError } = await import('./sentry');
    const first = new Error('first');
    reportError(first, { tags: { widget: 'The map' } });
    reportError(new Error('second'));
    await vi.waitFor(() =>
      expect(sdk.captureException).toHaveBeenCalledTimes(2),
    );
    expect(sdk.init).toHaveBeenCalledTimes(1);
    expect(sdk.captureException).toHaveBeenNthCalledWith(1, first, {
      tags: { widget: 'The map' },
    });
  });

  it('keeps an uncaught error thrown while the SDK downloads', async () => {
    const removeListener = vi.spyOn(window, 'removeEventListener');
    const { startErrorReporting } = await import('./sentry');
    startErrorReporting();
    const early = new Error('early');
    window.dispatchEvent(new ErrorEvent('error', { error: early }));
    await vi.waitFor(() =>
      expect(sdk.captureException).toHaveBeenCalledWith(early, undefined),
    );
    // Sentry's own handler takes over, so nothing is reported twice.
    expect(removeListener).toHaveBeenCalledWith('error', expect.any(Function));
  });
});
