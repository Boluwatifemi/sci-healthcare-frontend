// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Provider } from '@/lib/api';
import { ClinicComparison } from './ClinicComparison';

afterEach(cleanup);

const clinic = (address: string, price: string) =>
  ({
    address,
    name: address,
    country: 'NG',
    status: 'Active',
    registeredAt: '',
    services: [{ code: 1, label: 'GP visit', price }],
  }) as unknown as Provider;

const providers = [
  clinic('Alpha', '300000000'),
  clinic('Beta', '100000000'),
];

const names = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.textContent?.match(/Alpha|Beta/)?.[0]);

describe('ClinicComparison (#545)', () => {
  it('renders nothing until a clinic is pinned', () => {
    const { container } = render(
      <ClinicComparison providers={providers} pinned={[]} onUnpin={vi.fn()} />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('sorts by a service price and unpins', () => {
    const onUnpin = vi.fn();
    render(
      <ClinicComparison
        providers={providers}
        pinned={['Alpha', 'Beta']}
        onUnpin={onUnpin}
      />,
    );
    expect(names()).toEqual(['Alpha', 'Beta']);
    fireEvent.click(screen.getByRole('button', { name: /Sort by GP visit/ }));
    expect(names()).toEqual(['Beta', 'Alpha']);
    // The first row is Beta after sorting.
    fireEvent.click(screen.getAllByRole('button', { name: /unpin|stop comparing/i })[0]!);
    expect(onUnpin).toHaveBeenCalledWith('Beta');
  });
});
