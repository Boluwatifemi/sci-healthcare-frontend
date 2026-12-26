import type { Voucher } from './api';
import { parsePresenceQrPayload } from './presence-proof';

/**
 * Keyboard-first clinic-desk check-in (#505): the parts with no DOM.
 *
 * The desk flow is code → confirm patient → claim. A clerk either types the
 * number on the patient's pass or uses a USB/Bluetooth barcode scanner, which
 * "types" whatever the QR holds and presses Enter. So the code box accepts
 * every form a pass can carry, but only resolves to a numeric voucher id —
 * the only kind the contract issues.
 */

export type CheckInCode = {
  voucherId: string;
  /** The presence code (#285) when the pass carried one, else null. */
  presenceSecret: string | null;
};

function voucherNumber(raw: string): string | null {
  if (!/^\d{1,20}$/.test(raw)) return null;
  // "0042" on a hand-written note is voucher 42.
  return raw.replace(/^0+(?=\d)/, '');
}

/**
 * The voucher a typed or scanned code points at, or null.
 *
 * Accepts `42`, `#42`, `No. 42`-style padding, a voucher link
 * (`…/vouchers/42?contract=…`, what an ordinary pass encodes), a JSON
 * payload with `id`/`voucherId`, and a presence pass
 * (`sci-healthcare:presence:42:<secret>`).
 */
export function parseCheckInCode(raw: string): CheckInCode | null {
  const value = raw.trim();
  if (!value) return null;

  const presence = parsePresenceQrPayload(value);
  if (presence) {
    const voucherId = voucherNumber(presence.voucherId);
    return voucherId ? { voucherId, presenceSecret: presence.secret } : null;
  }

  if (value.startsWith('{') && value.endsWith('}')) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (parsed && typeof parsed === 'object') {
        const { id, voucherId } = parsed as { id?: unknown; voucherId?: unknown };
        const candidate = id ?? voucherId;
        if (typeof candidate === 'string' || typeof candidate === 'number') {
          const n = voucherNumber(String(candidate).replace(/^#/, ''));
          return n ? { voucherId: n, presenceSecret: null } : null;
        }
      }
    } catch {
      // Not JSON after all; fall through to the other forms.
    }
    return null;
  }

  const link = /\/vouchers\/(\d+)(?=$|[/?#])/.exec(value);
  if (link?.[1]) {
    const n = voucherNumber(link[1]);
    return n ? { voucherId: n, presenceSecret: null } : null;
  }

  const n = voucherNumber(value.replace(/^#\s*/, ''));
  return n ? { voucherId: n, presenceSecret: null } : null;
}

/** Why a looked-up voucher cannot be checked in here, if it cannot. */
export type CheckInProblem =
  | 'wrong-clinic'
  | 'already-claimed'
  | 'not-claimable'
  | 'expired';

/**
 * The reason this desk cannot claim `voucher`, or null when it can.
 * Mirrors what `claim` would reject, so the clerk hears it before the
 * wallet is asked to sign anything.
 */
export function checkInProblem(
  voucher: Pick<Voucher, 'provider' | 'status' | 'expiresAt'>,
  clinicAddress: string,
  now: number,
): CheckInProblem | null {
  if (voucher.provider.address !== clinicAddress) return 'wrong-clinic';
  if (voucher.status === 'Claimed' || voucher.status === 'Attested' || voucher.status === 'Settled') {
    return 'already-claimed';
  }
  if (voucher.status !== 'Funded') return 'not-claimable';
  if (new Date(voucher.expiresAt).getTime() <= now) return 'expired';
  return null;
}

/** The three steps, in order; `step` is 1-based for "Step 2 of 3". */
export const CHECK_IN_STEPS = ['code', 'patient', 'claim'] as const;
export type CheckInStep = (typeof CHECK_IN_STEPS)[number];

export function checkInStepNumber(step: CheckInStep): number {
  return CHECK_IN_STEPS.indexOf(step) + 1;
}
