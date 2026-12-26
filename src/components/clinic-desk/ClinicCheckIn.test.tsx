// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LocaleProvider } from '@/i18n/LocaleContext';

import { ClinicCheckIn } from './ClinicCheckIn';

const CLINIC = 'GDOOMATUOJPLIQMQ4WWXBEWR5UMKJW65CFKJJW3LV7XZYIEQHZPDQZKBK';
const OTHER = 'GDUPQ2ZJ7XLKWJ5HQ4SXN3VYB6TWB4TQHWZLC7XIIRQ5NBL5X3QJG45';
const REF = 'ab'.repeat(32);
const KEY = 'k'.repeat(32);

const mocks = vi.hoisted(() => ({
  voucher: vi.fn(),
  claim: vi.fn(),
  poll: vi.fn(),
  signTransaction: vi.fn(async (xdr: string) => xdr),
  connect: vi.fn(),
}));

vi.mock('@/lib/wallet', () => ({
  useWallet: () => ({
    address: CLINIC,
    signTransaction: mocks.signTransaction,
    connect: mocks.connect,
  }),
}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: { voucher: mocks.voucher },
}));
vi.mock('@/lib/protocol', () => ({ voucher: { claim: mocks.claim } }));
vi.mock('@/lib/reconcile', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/reconcile')>()),
  pollVoucherStatus: mocks.poll,
}));
vi.mock('@/lib/hooks', () => ({ invalidateVouchers: vi.fn() }));
vi.mock('@/lib/analytics', () => ({ trackEvent: vi.fn() }));
// The HMAC itself is covered by beneficiary.test.ts; here only the match matters.
vi.mock('@/lib/beneficiary', () => ({
  beneficiaryRef: vi.fn(async (id: string, key: string) =>
    id.trim().toLowerCase() === 'card-77' && key === KEY ? REF : 'cd'.repeat(32),
  ),
}));

function voucher(overrides: Record<string, unknown> = {}) {
  return {
    id: '42',
    funder: OTHER,
    beneficiaryRef: REF,
    provider: { address: CLINIC, name: 'Kibera Health Centre', country: 'KE' },
    serviceCode: 101,
    serviceLabel: 'Outpatient consult',
    amount: '30000000',
    amountDisplay: '3.00',
    status: 'Funded',
    createdAt: '2026-12-01T00:00:00Z',
    expiresAt: '2099-01-01T00:00:00Z',
    claimedAt: null,
    attestedAt: null,
    disputeDeadline: null,
    settledNet: null,
    settledFee: null,
    isSettleable: false,
    isRefundable: false,
    receipt: null,
    ...overrides,
  };
}

function renderCheckIn(onDone = vi.fn()) {
  render(
    <LocaleProvider initialLocale="en">
      <button type="button">elsewhere on the desk</button>
      <ClinicCheckIn onDone={onDone} />
    </LocaleProvider>,
  );
  return onDone;
}

const codeInput = () => screen.getByLabelText('Voucher number or pass code') as HTMLInputElement;

/** `c` from anywhere outside a field, then the code, then Enter. */
async function findVoucher(code: string) {
  fireEvent.keyDown(screen.getByText('elsewhere on the desk'), { key: 'c' });
  expect(document.activeElement).toBe(codeInput());
  fireEvent.change(codeInput(), { target: { value: code } });
  // Enter in a one-field form is an implicit submit; jsdom needs it spelled out.
  fireEvent.submit(codeInput().form!);
}

beforeEach(() => {
  mocks.voucher.mockReset();
  mocks.claim.mockReset();
  mocks.poll.mockReset();
  mocks.poll.mockResolvedValue('matched');
  mocks.claim.mockResolvedValue({ hash: 'f'.repeat(64) });
});

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});

// The full flow renders three steps and an async patient check; give slow CI
// runners room beyond the 5s default.
describe('ClinicCheckIn (#505)', { timeout: 20_000 }, () => {
  it('checks in and claims with the keyboard alone', async () => {
    mocks.voucher.mockResolvedValue(voucher());
    const onDone = renderCheckIn();

    await findVoucher('#42');
    expect(mocks.voucher).toHaveBeenCalledWith('42');

    // Step 2: focus is already in the patient check.
    const reference = await screen.findByLabelText('Patient reference');
    await waitFor(() => expect(document.activeElement).toBe(reference));
    fireEvent.change(reference, { target: { value: 'card-77' } });
    fireEvent.change(screen.getByLabelText('Patient secret key'), { target: { value: KEY } });
    fireEvent.keyDown(reference, { key: 'Enter' });

    // Step 3: focus lands on the claim button, so Enter claims.
    const claim = await screen.findByRole('button', { name: 'Claim voucher #42' });
    await waitFor(() => expect(document.activeElement).toBe(claim));
    fireEvent.click(claim);

    await waitFor(() => expect(mocks.claim).toHaveBeenCalledWith(CLINIC, '42', expect.any(Function)));
    // Back to step 1, ready for the next patient.
    await screen.findByText('Voucher #42 checked in. Ready for the next patient.');
    await waitFor(() => expect(document.activeElement).toBe(codeInput()));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('will not claim until the patient matches', async () => {
    mocks.voucher.mockResolvedValue(voucher());
    renderCheckIn();
    await findVoucher('42');

    const reference = await screen.findByLabelText('Patient reference');
    fireEvent.change(reference, { target: { value: 'someone-else' } });
    fireEvent.change(screen.getByLabelText('Patient secret key'), { target: { value: KEY } });
    fireEvent.keyDown(reference, { key: 'Enter' });

    await screen.findByText(/These details do not/);
    expect(screen.queryByRole('button', { name: /Claim voucher/ })).toBeNull();
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  it('reads a scanned patient pass without storing its presence code', async () => {
    mocks.voucher.mockResolvedValue(voucher());
    renderCheckIn();
    await findVoucher('sci-healthcare:presence:42:00ff00ff00ff00ff00ff00ff00ff00ff');
    await screen.findByLabelText('Patient reference');
    expect(mocks.voucher).toHaveBeenCalledWith('42');
    const stored = [window.sessionStorage, window.localStorage].flatMap((s) =>
      Object.keys(s).map((k) => s.getItem(k)),
    );
    expect(stored.join()).not.toContain('00ff00ff00ff');
  });

  it.each([
    [{ provider: { address: OTHER, name: 'Elsewhere', country: 'KE' } }, /funded for another clinic/],
    [{ status: 'Claimed' }, /already been claimed \(status: Claimed\)/],
    [{ status: 'Refunded' }, /cannot be claimed \(status: Refunded\)/],
    [{ expiresAt: '2020-01-01T00:00:00Z' }, /has expired/],
  ])('stops a voucher this desk cannot claim: %j', async (overrides, message) => {
    mocks.voucher.mockResolvedValue(voucher(overrides));
    renderCheckIn();
    await findVoucher('42');
    await screen.findByText(message);
    expect(screen.queryByLabelText('Patient reference')).toBeNull();
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  it('explains a code that is not a voucher without calling the API', async () => {
    renderCheckIn();
    await findVoucher('hello');
    await screen.findByText(/not a voucher number or pass code/);
    expect(mocks.voucher).not.toHaveBeenCalled();
  });

  it('starts over on Escape and returns focus to the code', async () => {
    mocks.voucher.mockResolvedValue(voucher());
    renderCheckIn();
    await findVoucher('42');
    const reference = await screen.findByLabelText('Patient reference');

    fireEvent.keyDown(reference, { key: 'Escape' });

    await waitFor(() => expect(document.activeElement).toBe(codeInput()));
    expect(screen.queryByLabelText('Patient reference')).toBeNull();
    expect(codeInput().value).toBe('');
  });

  it('keeps the claim focused for a retry when it fails', async () => {
    mocks.voucher.mockResolvedValue(voucher());
    mocks.claim.mockRejectedValueOnce(new Error('User declined'));
    renderCheckIn();
    await findVoucher('42');
    const reference = await screen.findByLabelText('Patient reference');
    fireEvent.change(reference, { target: { value: 'card-77' } });
    fireEvent.change(screen.getByLabelText('Patient secret key'), { target: { value: KEY } });
    fireEvent.keyDown(reference, { key: 'Enter' });
    const claim = await screen.findByRole('button', { name: 'Claim voucher #42' });

    fireEvent.click(claim);

    await waitFor(() => expect(mocks.claim).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Claim voucher #42' }),
    ));
  });
});
