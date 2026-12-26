// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LocaleProvider } from '@/i18n/LocaleContext';
import { STORAGE_KEYS } from '@/lib/storage';

import { DensityToggle } from './DensityToggle';

function renderToggle() {
  return render(
    <LocaleProvider initialLocale="en">
      <DensityToggle />
    </LocaleProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  delete document.documentElement.dataset.density;
});
afterEach(cleanup);

describe('DensityToggle (#502)', () => {
  it('is a labelled radio group with comfortable selected by default', () => {
    renderToggle();
    expect(screen.getByRole('group', { name: 'List density' })).toBeDefined();
    expect((screen.getByRole('radio', { name: 'Comfortable' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('radio', { name: 'Compact' }) as HTMLInputElement).checked).toBe(false);
  });

  it('switches to compact, applies it to <html> and remembers it', () => {
    renderToggle();
    fireEvent.click(screen.getByRole('radio', { name: 'Compact' }));
    expect((screen.getByRole('radio', { name: 'Compact' }) as HTMLInputElement).checked).toBe(true);
    expect(document.documentElement.dataset.density).toBe('compact');
    expect(window.localStorage.getItem(STORAGE_KEYS.DENSITY)).toBe('compact');
  });

  it('starts from the stored choice after a reload', () => {
    window.localStorage.setItem(STORAGE_KEYS.DENSITY, 'compact');
    renderToggle();
    expect((screen.getByRole('radio', { name: 'Compact' }) as HTMLInputElement).checked).toBe(true);
    expect(document.documentElement.dataset.density).toBe('compact');
  });

  it('follows a change made in another tab', () => {
    renderToggle();
    window.localStorage.setItem(STORAGE_KEYS.DENSITY, 'compact');
    fireEvent(window, new StorageEvent('storage', { key: STORAGE_KEYS.DENSITY }));
    expect((screen.getByRole('radio', { name: 'Compact' }) as HTMLInputElement).checked).toBe(true);
    expect(document.documentElement.dataset.density).toBe('compact');
  });
});
