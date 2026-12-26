// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LocaleProvider } from '@/i18n/LocaleContext';
import { PwaInstallPrompt } from './PwaInstallPrompt';

afterEach(() => {
  cleanup();
});

describe('PwaInstallPrompt', () => {
  it('shows the browser install prompt only when the browser offers it', async () => {
    const prompt = vi.fn().mockResolvedValue(undefined);
    const installEvent = Object.assign(new Event('beforeinstallprompt'), {
      prompt,
      userChoice: Promise.resolve({ outcome: 'accepted', platform: 'web' }),
    });

    render(
      createElement(LocaleProvider, null, createElement(PwaInstallPrompt)),
    );

    expect(screen.queryByRole('button', { name: 'Install app' })).toBeNull();
    await act(async () => {
      window.dispatchEvent(installEvent);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Install app' }));

    await act(async () => {
      await Promise.resolve();
    });
    expect(prompt).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Install app' })).toBeNull();
  });

  it('surfaces a failed browser prompt', async () => {
    const installEvent = Object.assign(new Event('beforeinstallprompt'), {
      prompt: vi.fn().mockRejectedValue(new Error('prompt unavailable')),
      userChoice: Promise.resolve({ outcome: 'dismissed', platform: 'web' }),
    });

    render(
      createElement(LocaleProvider, null, createElement(PwaInstallPrompt)),
    );
    await act(async () => {
      window.dispatchEvent(installEvent);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Install app' }));

    expect(
      await screen.findByText(
        'The app could not be installed. Please try again.',
      ),
    ).toBeTruthy();
  });
});
