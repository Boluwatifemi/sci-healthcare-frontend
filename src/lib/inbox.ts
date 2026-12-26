import type { Voucher } from './api';

/**
 * The needs-attention inbox (#495).
 *
 * A wallet can be a funder, a clinic and an attester at once, and each role
 * has its own page with its own list. This folds the three into one answer to
 * "what is waiting on me?", grouped by role, with each item linking straight
 * to the voucher.
 *
 * Pure: it takes the vouchers already fetched for each role and the clock,
 * and returns the items, so every rule below is unit-tested without a wallet
 * or a network. Each rule mirrors one the contract enforces (see
 * `voucher-actions.ts`), so the inbox never lists an action that would be
 * refused.
 *
 * - Funder: a refund the contract will now accept; a claim still inside its
 *   dispute window, which the funder may want to check before it settles;
 *   and a funded voucher that expires within a week, so the patient can be
 *   reminded to attend.
 * - Clinic: a funded voucher it can claim once the patient is seen, and a
 *   voucher whose dispute window has closed and can be settled to be paid.
 * - Attester: a claim from another clinic waiting for confirmation. The
 *   contract refuses an attestation from the clinic being paid, so the
 *   wallet's own claims are left out.
 */

export type InboxRole = 'funder' | 'clinic' | 'attester';

export type InboxKind =
  'refund' | 'reviewClaim' | 'expiringSoon' | 'claim' | 'settle' | 'attest';

export type InboxItem = {
  /** Stable React key: one voucher can appear once per role. */
  key: string;
  role: InboxRole;
  kind: InboxKind;
  voucherId: string;
  clinicName: string;
  serviceLabel: string | null;
  serviceCode: number;
  amountDisplay: string;
  /** When the item stops being actionable, in ms; null when it does not lapse. */
  dueAt: number | null;
  href: string;
};

export type Inbox = Record<InboxRole, InboxItem[]>;

export const INBOX_ROLES: readonly InboxRole[] = [
  'funder',
  'clinic',
  'attester',
];

/** A funded voucher this close to expiry is flagged to its funder. */
export const EXPIRING_SOON_MS = 7 * 24 * 60 * 60 * 1000;

/** Where each role's full list lives, for "see all" links. */
export const ROLE_PAGES: Record<InboxRole, string> = {
  funder: '/my',
  clinic: '/clinic',
  attester: '/attest',
};

export type InboxSources = {
  wallet: string;
  /** Vouchers this wallet funded that may still need it (not settled or refunded). */
  funded: readonly Voucher[];
  /** Vouchers paid to this wallet as a clinic. */
  received: readonly Voucher[];
  /** Claimed vouchers awaiting an attester, any clinic. */
  claimed: readonly Voucher[];
  /** Whether the wallet is on the attester allowlist. */
  isAttester: boolean;
  nowMs: number;
};

function time(value: string | Date | null | undefined): number | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function item(
  role: InboxRole,
  kind: InboxKind,
  v: Voucher,
  dueAt: number | null,
): InboxItem {
  return {
    key: `${role}:${kind}:${v.id}`,
    role,
    kind,
    voucherId: v.id,
    clinicName: v.provider.name,
    serviceLabel: v.serviceLabel ?? null,
    serviceCode: v.serviceCode,
    amountDisplay: v.amountDisplay,
    dueAt,
    href: `/vouchers/${encodeURIComponent(v.id)}`,
  };
}

/** Soonest deadline first; items that do not lapse go last, newest id first. */
function byUrgency(a: InboxItem, b: InboxItem): number {
  if (a.dueAt !== null && b.dueAt !== null && a.dueAt !== b.dueAt)
    return a.dueAt - b.dueAt;
  if (a.dueAt === null && b.dueAt !== null) return 1;
  if (a.dueAt !== null && b.dueAt === null) return -1;
  return (
    Number(b.voucherId) - Number(a.voucherId) || a.key.localeCompare(b.key)
  );
}

function uniqueById(vouchers: readonly Voucher[]): Voucher[] {
  const seen = new Map<string, Voucher>();
  for (const v of vouchers) if (!seen.has(v.id)) seen.set(v.id, v);
  return [...seen.values()];
}

function funderItems(
  wallet: string,
  vouchers: readonly Voucher[],
  now: number,
): InboxItem[] {
  const items: InboxItem[] = [];
  for (const v of uniqueById(vouchers)) {
    if (v.funder !== wallet) continue;
    if (v.isRefundable) {
      items.push(item('funder', 'refund', v, null));
      continue;
    }
    if (v.status === 'Claimed' || v.status === 'Attested') {
      const deadline = time(v.disputeDeadline);
      if (deadline === null || deadline > now)
        items.push(item('funder', 'reviewClaim', v, deadline));
      continue;
    }
    if (v.status === 'Funded') {
      const expires = time(v.expiresAt);
      if (
        expires !== null &&
        expires > now &&
        expires - now <= EXPIRING_SOON_MS
      ) {
        items.push(item('funder', 'expiringSoon', v, expires));
      }
    }
  }
  return items.sort(byUrgency);
}

function clinicItems(
  wallet: string,
  vouchers: readonly Voucher[],
  now: number,
): InboxItem[] {
  const items: InboxItem[] = [];
  for (const v of uniqueById(vouchers)) {
    if (v.provider.address !== wallet) continue;
    if (v.isSettleable) {
      items.push(item('clinic', 'settle', v, null));
    } else if (v.status === 'Funded') {
      const expires = time(v.expiresAt);
      if (expires === null || expires > now)
        items.push(item('clinic', 'claim', v, expires));
    }
  }
  return items.sort(byUrgency);
}

function attesterItems(
  wallet: string,
  vouchers: readonly Voucher[],
): InboxItem[] {
  return uniqueById(vouchers)
    .filter((v) => v.status === 'Claimed' && v.provider.address !== wallet)
    .map((v) => item('attester', 'attest', v, time(v.refundableAt)))
    .sort(byUrgency);
}

export function buildInbox(sources: InboxSources): Inbox {
  const { wallet, nowMs } = sources;
  return {
    funder: funderItems(wallet, sources.funded, nowMs),
    clinic: clinicItems(wallet, sources.received, nowMs),
    attester: sources.isAttester ? attesterItems(wallet, sources.claimed) : [],
  };
}

export function inboxCount(inbox: Inbox): number {
  return INBOX_ROLES.reduce((sum, role) => sum + inbox[role].length, 0);
}
