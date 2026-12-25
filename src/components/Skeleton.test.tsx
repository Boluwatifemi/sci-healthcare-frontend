// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Skeleton, SkeletonCard, SkeletonRow } from './Skeleton';

/**
 * Loading placeholders (#568). Their job is to look like content to the eye
 * and to say "loading" to a screen reader exactly once, without announcing
 * every grey bar.
 */

afterEach(cleanup);

describe('Skeleton', () => {
  it('is decorative by default', () => {
    const { container } = render(<Skeleton />);
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe(
      'true',
    );
  });

  it('can be exposed when a caller wants it announced', () => {
    const { container } = render(<Skeleton aria-hidden={false} />);
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe(
      'false',
    );
  });

  it('pulses, but not for people who ask for reduced motion, and merges a class', () => {
    const { container } = render(<Skeleton className="h-4 w-10" />);
    const cls = container.firstElementChild?.className ?? '';
    expect(cls).toContain('animate-pulse');
    expect(cls).toContain('motion-reduce:animate-none');
    expect(cls).toContain('h-4 w-10');
  });
});

describe('SkeletonRow', () => {
  it('is one busy status region with a single spoken label', () => {
    render(<SkeletonRow />);
    const region = screen.getByRole('status');
    expect(region.getAttribute('aria-busy')).toBe('true');
    expect(region.getAttribute('aria-label')).toBe('Loading content');
    expect(screen.getAllByText('Loading…')).toHaveLength(1);
  });

  it('draws a second line only when asked for more than one', () => {
    const { container, rerender } = render(<SkeletonRow lines={1} />);
    const bars = () => container.querySelectorAll('[aria-hidden="true"]').length;
    const one = bars();
    rerender(<SkeletonRow lines={2} />);
    expect(bars()).toBe(one + 1);
  });
});

describe('SkeletonCard', () => {
  it('is one busy status region labelled as a card', () => {
    render(<SkeletonCard />);
    const region = screen.getByRole('status');
    expect(region.getAttribute('aria-busy')).toBe('true');
    expect(region.getAttribute('aria-label')).toBe('Loading card');
  });

  it('hides every bar from assistive technology', () => {
    const { container } = render(<SkeletonCard lines={4} />);
    const bars = container.querySelectorAll('.animate-pulse');
    expect(bars.length).toBeGreaterThan(3);
    for (const bar of bars) expect(bar.getAttribute('aria-hidden')).toBe('true');
  });

  it('draws more placeholder lines when it is given more', () => {
    const count = (lines: number) => {
      const { container, unmount } = render(<SkeletonCard lines={lines} />);
      const n = container.querySelectorAll('.animate-pulse').length;
      unmount();
      return n;
    };
    expect(count(5)).toBeGreaterThan(count(1));
  });
});
