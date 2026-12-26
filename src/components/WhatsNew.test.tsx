// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SEEN = 'sci:whats-new-seen';

/** A new page load: module state is per load, storage is not. */
async function load() {
  cleanup();
  vi.resetModules();
  const { WhatsNew } = await import('./WhatsNew');
  render(<WhatsNew />);
}

function panel() {
  return screen.queryByRole('region', { name: 'What’s new' });
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe('WhatsNew (#506)', () => {
  it('stays quiet on a first visit and remembers where it started', async () => {
    await load();
    expect(panel()).toBeNull();
    expect(localStorage.getItem(SEEN)).not.toBeNull();
  });

  it('shows the changes once after an update', async () => {
    localStorage.setItem(SEEN, '2000-01-01');
    await load();
    expect(panel()).not.toBeNull();
    expect(screen.getAllByRole('listitem').length).toBeGreaterThan(0);

    await load();
    expect(panel()).toBeNull();
  });

  it('can be dismissed', async () => {
    localStorage.setItem(SEEN, '2000-01-01');
    await load();
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(panel()).toBeNull();
  });
});
