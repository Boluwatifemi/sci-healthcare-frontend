import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.hoisted(() => {
  const mock = vi.fn();
  globalThis.fetch = mock as unknown as typeof fetch;
  return mock;
});

import { api, parseVoucherEvents } from './api';

const FUNDER = 'GCFIRY65OQE7DFP5KLNS2PF2LVZMUZYJX4OZIEQ36N2IQANUB5XVYOJR';

beforeEach(() => fetchMock.mockReset());

/**
 * `GET /vouchers/:id/events` (#18, backend #13). The response envelope is
 * not settled yet and an indexer that predates the endpoint answers 404,
 * so parsing accepts both documented shapes and treats anything unexpected
 * as "no events" instead of throwing: the timeline then shows its dates
 * without links, which is the fallback the issue asks for.
 */
describe('parseVoucherEvents', () => {
  it('accepts a bare array of events', () => {
    const events = [
      {
        id: '0-1',
        name: 'voucher_created',
        txHash: 'HASHCREATE',
        voucherId: '1',
      },
      {
        id: '0-2',
        name: 'voucher_claimed',
        txHash: 'HASHCLAIM',
        voucherId: '1',
      },
    ];
    expect(parseVoucherEvents(events)).toEqual(events);
  });

  it('accepts an envelope carrying the rows', () => {
    const rows = [{ id: '0-1', name: 'voucher_created', txHash: 'HASHCREATE' }];
    expect(parseVoucherEvents({ total: 1, events: rows })).toEqual(rows);
    // Tolerates an envelope whose `events` is not a list.
    expect(parseVoucherEvents({ total: 1 })).toEqual([]);
  });

  it('reads an unavailable endpoint as "no events", not an error', () => {
    expect(parseVoucherEvents({ message: 'Not found' })).toEqual([]);
    expect(parseVoucherEvents({})).toEqual([]);
    expect(parseVoucherEvents(null)).toEqual([]);
    expect(parseVoucherEvents(undefined)).toEqual([]);
    expect(parseVoucherEvents('Not found')).toEqual([]);
  });

  it('drops malformed rows instead of failing the whole list', () => {
    const good = { id: '0-1', name: 'voucher_created', txHash: 'HASHCREATE' };
    expect(
      parseVoucherEvents([
        good,
        { id: '0-2', name: 'voucher_claimed', txHash: '' },
        { id: '0-3', txHash: 'HASHNONAME' },
        { id: '0-4', name: 'voucher_attested' },
        null,
        42,
      ]),
    ).toEqual([good]);
  });
});

describe('api.funderVouchers', () => {
  it('walks every paginated voucher and deduplicates overlapping pages', async () => {
    const reply = (vouchers: { id: string }[]) =>
      new Response(JSON.stringify({ total: 101, vouchers }), {
        headers: { 'content-type': 'application/json' },
      });
    fetchMock
      .mockResolvedValueOnce(
        reply(
          Array.from({ length: 100 }, (_, index) => ({
            id: String(index + 1),
          })),
        ),
      )
      .mockResolvedValueOnce(reply([{ id: '100' }, { id: '101' }]));

    const vouchers = await api.funderVouchers(FUNDER);

    expect(vouchers).toHaveLength(101);
    expect(vouchers[0]?.id).toBe('1');
    expect(vouchers[100]?.id).toBe('101');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondUrl = new URL(String(fetchMock.mock.calls[1]![0]));
    expect(secondUrl.searchParams.get('funder')).toBe(FUNDER);
    expect(secondUrl.searchParams.get('limit')).toBe('100');
    expect(secondUrl.searchParams.get('offset')).toBe('100');
  });
});
