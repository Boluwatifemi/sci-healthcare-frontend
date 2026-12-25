// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, describe, expect, it } from 'vitest';

import { LoadMore, useInfiniteList } from './InfiniteScroll';

afterEach(cleanup);

const rows = ['a', 'b', 'c', 'd', 'e'];

function List() {
  const list = useInfiniteList(
    'letters',
    async (offset) => ({
      total: rows.length,
      rows: rows.slice(offset, offset + 2),
    }),
    (page) => page.rows,
    2,
  );
  return (
    <>
      <p>{list.items.join('')}</p>
      <LoadMore
        hasMore={list.hasMore}
        loading={list.isLoadingMore}
        failed={Boolean(list.error)}
        onLoadMore={list.loadMore}
      />
    </>
  );
}

describe('infinite list (#553)', () => {
  it('appends pages until the total is reached', async () => {
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <List />
      </SWRConfig>,
    );

    await screen.findByText('ab');
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByText('abcd');
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByText('abcde');
    expect(screen.queryByRole('button')).toBeNull();
  });
});
