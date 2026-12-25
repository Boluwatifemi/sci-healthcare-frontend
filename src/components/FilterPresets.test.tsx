// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LocaleProvider } from '@/i18n/LocaleContext';
import { STORAGE_KEYS } from '@/lib/storage';

import { FilterPresets } from './FilterPresets';
import { LocalDataControls } from './LocalDataControls';

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

/** A stand-in list page: one search box, like the clinic directory. */
function Directory() {
  const [filters, setFilters] = useState<Record<string, string>>({});
  return (
    <LocaleProvider>
      <input
        aria-label="q"
        value={filters.q ?? ''}
        onChange={(e) => setFilters({ ...filters, q: e.target.value })}
      />
      <output>{JSON.stringify(filters)}</output>
      <FilterPresets scope="directory" current={filters} onApply={setFilters} />
      <LocalDataControls />
    </LocaleProvider>
  );
}

const search = (q: string) =>
  fireEvent.change(screen.getByLabelText('q'), { target: { value: q } });

function saveAs(name: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Save these filters' }));
  fireEvent.change(screen.getByLabelText('Name for these filters'), {
    target: { value: name },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
}

describe('FilterPresets (#515)', () => {
  it('stays out of the way until there is something to save', () => {
    render(<Directory />);
    expect(
      screen.queryByRole('button', { name: 'Save these filters' }),
    ).toBeNull();
    search('dental');
    expect(
      screen.getByRole('button', { name: 'Save these filters' }),
    ).toBeTruthy();
  });

  it('saves the filters, survives a new visit, and applies in one click', () => {
    render(<Directory />);
    search('dental');
    saveAs('Dentists');
    expect(screen.getByText('Saved “Dentists”.')).toBeTruthy();
    // Nothing new to save while the preset is in use.
    expect(
      screen.queryByRole('button', { name: 'Save these filters' }),
    ).toBeNull();

    cleanup();
    render(<Directory />);
    const chip = screen.getByRole('button', { name: 'Dentists' });
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(chip);
    expect(screen.getByText('{"q":"dental"}')).toBeTruthy();
    expect(chip.getAttribute('aria-pressed')).toBe('true');
  });

  it('deletes a preset', () => {
    render(<Directory />);
    search('dental');
    saveAs('Dentists');
    fireEvent.click(
      screen.getByRole('button', { name: /Delete saved filters/ }),
    );
    expect(screen.queryByRole('button', { name: 'Dentists' })).toBeNull();
    expect(screen.getByText('Deleted “Dentists”.')).toBeTruthy();
  });

  it('is cleared with the local data, after confirming', () => {
    render(<Directory />);
    search('dental');
    saveAs('Dentists');
    fireEvent.click(screen.getByRole('button', { name: 'Clear shortcuts' }));
    expect(window.localStorage.getItem(STORAGE_KEYS.FILTER_PRESETS)).toContain(
      'Dentists',
    );

    const buttons = screen.getAllByRole('button', { name: 'Clear shortcuts' });
    fireEvent.click(buttons.at(-1)!);
    expect(screen.getByText('Saved shortcuts cleared.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Dentists' })).toBeNull();
  });
});
