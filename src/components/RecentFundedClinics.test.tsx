// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LocaleProvider } from '@/i18n/LocaleContext';
import type { Provider } from '@/lib/api';
import { getRecentFundedClinics, rememberFundedClinic } from '@/lib/recent-clinics';

import { RecentFundedClinics } from './RecentFundedClinics';

const address = (letter: string) => `G${'A'.repeat(54)}${letter}`;
const KIBERA = address('K');
const MAMA = address('M');
const SUSPENDED = address('S');

const providers = [
  { address: KIBERA, name: 'Kibera Health Centre', country: 'KE' },
  { address: MAMA, name: 'Mama Clinic', country: 'NG' },
] as unknown as Provider[];

function renderStrip(list: readonly Provider[] = providers) {
  return render(
    <LocaleProvider initialLocale="en">
      <RecentFundedClinics providers={list} />
    </LocaleProvider>,
  );
}

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe('RecentFundedClinics (#504)', () => {
  it('renders nothing for a first-time funder', () => {
    const { container } = renderStrip();
    expect(container.textContent).toBe('');
  });

  it('offers recently funded clinics, newest first, as links to their checkout', () => {
    rememberFundedClinic(KIBERA);
    rememberFundedClinic(MAMA);
    renderStrip();

    const links = screen.getAllByRole('link');
    expect(links.map((l) => l.getAttribute('aria-label'))).toEqual([
      'Fund Mama Clinic again',
      'Fund Kibera Health Centre again',
    ]);
    expect(links[0]!.getAttribute('href')).toBe(`/clinics/${MAMA}`);
  });

  it('skips a clinic that is no longer in the active directory', () => {
    rememberFundedClinic(SUSPENDED);
    rememberFundedClinic(KIBERA);
    renderStrip();
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.queryByText(SUSPENDED)).toBeNull();
  });

  it('updates when a clinic is funded in the background', () => {
    renderStrip();
    expect(screen.queryByRole('link')).toBeNull();
    act(() => rememberFundedClinic(KIBERA));
    expect(screen.getByRole('link', { name: 'Fund Kibera Health Centre again' })).toBeDefined();
  });

  it('clears the list from storage and the page', () => {
    rememberFundedClinic(KIBERA);
    renderStrip();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByRole('link')).toBeNull();
    expect(getRecentFundedClinics()).toEqual([]);
  });
});
