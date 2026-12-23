// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Breadcrumbs } from './Breadcrumbs';

afterEach(cleanup);

describe('Breadcrumbs', () => {
  it('starts at Home, links the parents and shows the current page as text', () => {
    render(
      <Breadcrumbs
        items={[
          { label: 'Kano Clinic', href: '/clinics/GABC' },
          { label: 'Malaria test' },
        ]}
      />,
    );

    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(nav).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Home' }).getAttribute('href')).toBe('/');
    expect(screen.getByRole('link', { name: 'Kano Clinic' }).getAttribute('href')).toBe('/clinics/GABC');
    const current = screen.getByText('Malaria test');
    expect(current.getAttribute('aria-current')).toBe('page');
    expect(current.closest('a')).toBeNull();
  });

  it('never links the last crumb, even when it has an href', () => {
    render(<Breadcrumbs items={[{ label: 'Kano Clinic', href: '/clinics/GABC' }]} />);

    expect(screen.queryByRole('link', { name: 'Kano Clinic' })).toBeNull();
    expect(screen.getByText('Kano Clinic').getAttribute('aria-current')).toBe('page');
  });

  it('lists the crumbs in order', () => {
    render(<Breadcrumbs items={[{ label: 'A', href: '/a' }, { label: 'B' }]} />);

    expect(screen.getAllByRole('listitem').map((li) => li.textContent?.replace('/', ''))).toEqual(['Home', 'A', 'B']);
  });
});
