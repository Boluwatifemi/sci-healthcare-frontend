'use client';

import { useEffect, useRef } from 'react';
import useSWRInfinite from 'swr/infinite';

import { Button } from '@/components/ui';

/**
 * A paginated route read as one growing list (#553). `scope` names the cache
 * entry and `null` pauses fetching; `fetcher` receives the row offset.
 */
export function useInfiniteList<Page, Item>(
  scope: string | null,
  fetcher: (offset: number) => Promise<Page>,
  select: (page: Page) => Item[],
  pageSize: number,
) {
  const { data, error, size, setSize, isLoading, isValidating, mutate } =
    useSWRInfinite(
      (index: number, previous: Page | null) => {
        if (!scope) return null;
        if (previous && select(previous).length < pageSize) return null;
        return [scope, index * pageSize] as const;
      },
      ([, offset]) => fetcher(offset),
    );

  const pages = data ?? [];
  const items = pages.flatMap(select);
  const last = pages[pages.length - 1];
  const total = (last as { total?: number } | undefined)?.total ?? items.length;

  return {
    items,
    total,
    error,
    mutate,
    isLoading,
    isLoadingMore: isValidating && pages.length < size,
    // A failed page stops the automatic fetching; the button retries it.
    hasMore: items.length < total && select(last as Page).length > 0,
    loadMore: () => (error ? void mutate() : void setSize(pages.length + 1)),
  };
}

/**
 * Loads the next page as the end of the list scrolls into view. The button is
 * the same action for keyboards and for browsers without IntersectionObserver.
 */
export function LoadMore({
  hasMore,
  loading,
  failed,
  onLoadMore,
}: {
  hasMore: boolean;
  loading: boolean;
  failed: boolean;
  onLoadMore: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const load = useRef(onLoadMore);
  useEffect(() => {
    load.current = onLoadMore;
  });

  useEffect(() => {
    const node = ref.current;
    if (!node || loading || failed || !('IntersectionObserver' in window))
      return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        observer.disconnect();
        load.current();
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loading, failed]);

  if (!hasMore) return null;
  return (
    <div ref={ref} className="flex justify-center">
      <Button variant="ghost" disabled={loading} onClick={onLoadMore}>
        {loading ? 'Loading…' : 'Load more'}
      </Button>
    </div>
  );
}
