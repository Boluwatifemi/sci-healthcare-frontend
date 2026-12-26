// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LocaleProvider } from '@/i18n/LocaleContext';
import { getScannedPresenceCode } from '@/lib/presence-proof';
import { scanBatch } from '@/lib/scan-batch';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => '/clinic',
  useSearchParams: () => new URLSearchParams(),
}));

const CLINIC = 'GCLINIC';
vi.mock('@/lib/wallet', () => ({
  useWallet: () => ({ address: CLINIC }),
}));

// Voucher 99 belongs to another clinic; 404 fails to load.
vi.mock('@/lib/hooks', () => ({
  useVoucher: (id: string) =>
    id === '404'
      ? { voucher: null, error: 'Not found', isLoading: false }
      : {
          voucher: {
            id,
            provider: {
              address: id === '99' ? 'GOTHER' : CLINIC,
              name: 'Clinic',
              country: 'NG',
            },
          },
          error: null,
          isLoading: false,
        },
}));

vi.mock('@/components/VoucherRow', () => ({
  VoucherRow: ({ v, actions }: { v: { id: string }; actions: string[] }) => (
    <div data-testid={`row-${v.id}`}>{actions.join(',')}</div>
  ),
}));

const { ClinicScanControl, ScannedBatchReview } =
  await import('./ClinicScanBatch');

const CODE = '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d';

async function renderDesk() {
  render(
    <LocaleProvider>
      <ClinicScanControl />
      <ScannedBatchReview />
    </LocaleProvider>,
  );
  // jsdom has no camera: the scanner falls back to typing.
  fireEvent.click(screen.getByRole('button', { name: /Scan voucher QR/ }));
  // The scanner is downloaded when it is first opened.
  await screen.findByRole('dialog');
}

function type(voucher: string, code = '') {
  fireEvent.change(screen.getByLabelText(/enter voucher number/i), {
    target: { value: voucher },
  });
  fireEvent.change(screen.getByLabelText(/Presence code/), {
    target: { value: code },
  });
  fireEvent.submit(
    screen.getByLabelText(/enter voucher number/i).closest('form')!,
  );
}

beforeEach(() => {
  push.mockReset();
  window.sessionStorage.clear();
  act(() => scanBatch.clear());
});
afterEach(cleanup);

describe('manual entry at the clinic desk (#490)', () => {
  it('opens a typed voucher and keeps its presence code for the claim', async () => {
    await renderDesk();
    expect(
      await screen.findByText(/not supported by your browser/),
    ).toBeTruthy();

    type('42', CODE.toUpperCase());

    expect(push).toHaveBeenCalledWith('/vouchers/42');
    expect(getScannedPresenceCode('42')).toBe(CODE);
    // The patient's secret stays in memory, never in browser storage.
    for (const storage of [window.sessionStorage, window.localStorage]) {
      expect(JSON.stringify({ ...storage })).not.toContain(CODE);
    }
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('accepts a pasted patient pass the camera could not read', async () => {
    await renderDesk();
    type(`sci-healthcare:presence:7:${CODE}`);
    expect(push).toHaveBeenCalledWith('/vouchers/7');
    expect(getScannedPresenceCode('7')).toBe(CODE);
  });

  it('explains a mistyped code instead of opening the voucher', async () => {
    await renderDesk();
    type('42', CODE.slice(1));
    expect(screen.getByRole('alert').textContent).toMatch(/32 characters/);
    expect(push).not.toHaveBeenCalled();

    type('not a voucher');
    expect(screen.getByRole('alert').textContent).toMatch(
      /not a voucher number/,
    );
  });
});

describe('batch scanning at the clinic desk (#491)', () => {
  it('queues several vouchers and acts on them from a review list', async () => {
    await renderDesk();
    fireEvent.click(screen.getByRole('checkbox', { name: /Batch scan/ }));

    type('42', CODE);
    expect(screen.getByText('Added #42 to the batch.')).toBeTruthy();
    type('43');
    type('42');
    expect(screen.getByText('#42 is already in the batch.')).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
    // The scanner stays open, listing the batch.
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(
      screen.getByRole('list', { name: 'Vouchers in this batch' }).textContent,
    ).toMatch(/#42.*#43/);

    fireEvent.click(
      screen.getByRole('button', { name: 'Review 2 scanned vouchers' }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();

    const heading = screen.getByRole('heading', {
      name: 'Scanned vouchers (2)',
    });
    expect(heading).toBeTruthy();
    expect(screen.getByTestId('row-42').textContent).toBe('claim,settle');
    expect(screen.getByTestId('row-43')).toBeTruthy();
    expect(screen.getAllByText('Presence code captured')).toHaveLength(1);
    expect(
      JSON.parse(window.sessionStorage.getItem('sci-scan-batch')!),
    ).toEqual(['42', '43']);

    fireEvent.click(
      screen.getByRole('button', { name: 'Remove #42 from the batch' }),
    );
    expect(screen.queryByTestId('row-42')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Clear batch' }));
    expect(
      screen.queryByRole('heading', { name: /Scanned vouchers/ }),
    ).toBeNull();
    expect(window.sessionStorage.getItem('sci-scan-batch')).toBeNull();
  });

  it('flags vouchers this desk cannot act on', () => {
    act(() => {
      scanBatch.add('99');
      scanBatch.add('404');
    });
    render(
      <LocaleProvider>
        <ScannedBatchReview />
      </LocaleProvider>,
    );
    expect(screen.getByText(/issued to a different clinic/)).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(
      /#404 could not be loaded/,
    );
  });
});
