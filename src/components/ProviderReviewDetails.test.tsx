// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { Provider } from '@/lib/api';

import { ProviderReviewDetails } from './ProviderReviewDetails';

afterEach(cleanup);

const base: Provider = {
  address: 'GABC',
  name: 'Clinic',
  country: 'NG',
  status: 'Pending',
  registeredAt: '2026-12-01T00:00:00.000Z',
  services: [{ code: 1, label: 'Consultation', price: '1', priceDisplay: '1' }],
};

describe('ProviderReviewDetails', () => {
  it('shows date, services and safe links', () => {
    render(
      <ProviderReviewDetails
        provider={{ ...base, metadata: { website: 'https://clinic.example', contact: 'javascript:x' } }}
      />,
    );
    expect(screen.getByText('1 Dec 2026')).toBeTruthy();
    expect(screen.getByText('Consultation')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Website: clinic.example' })).toBeTruthy();
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('says so when nothing was submitted', () => {
    render(<ProviderReviewDetails provider={{ ...base, services: [] }} />);
    expect(screen.getByText('None listed')).toBeTruthy();
    expect(screen.getByText('No website or contact submitted')).toBeTruthy();
  });
});
