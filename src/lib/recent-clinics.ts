import { useSyncExternalStore } from 'react';

import { getStorageItem, removeStorageItem, setStorageItem, STORAGE_KEYS } from './storage';

/**
 * Recently funded clinics (#504).
 *
 * Repeat funders tend to fund the same few clinics again, but the directory
 * makes them find each one from scratch. This keeps a short, newest-first
 * list of the clinics this browser funded, shown as quick picks where a
 * checkout starts (the clinic directory).
 *
 * Only a clinic's public Stellar address is kept: no amount, service,
 * voucher, funder or patient detail — the same data anyone can read from the
 * registry. It lives in `localStorage` under a registered key, so clearing
 * site data (or `clearAppStorage`) removes it, and the quick-pick strip has
 * its own "Clear" for removing it alone.
 *
 * Recording happens in `voucher.create*` (src/lib/protocol.ts) rather than in
 * a page, because a voucher can be funded by several paths — one service,
 * a basket, an XLM swap, a fee-bumped retry — and every one goes through
 * those calls.
 */

export const MAX_RECENT_FUNDED_CLINICS = 5;
const STORAGE_KEY = STORAGE_KEYS.RECENT_FUNDED_CLINICS;
const CHANGE_EVENT = 'sci-recent-funded-clinics-change';

/** A Stellar account (G…) or contract (C…) address in StrKey form. */
const ADDRESS = /^[GC][A-Z2-7]{55}$/;

/** Puts `address` first, drops any older copy, keeps the newest few. */
export function addRecentFundedClinic(
  addresses: readonly string[],
  address: string,
): string[] {
  if (!ADDRESS.test(address)) return addresses.slice(0, MAX_RECENT_FUNDED_CLINICS);
  return [address, ...addresses.filter((a) => a !== address)].slice(
    0,
    MAX_RECENT_FUNDED_CLINICS,
  );
}

/** Tolerates anything in storage: a bad value reads as an empty list. */
export function parseRecentFundedClinics(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((a): a is string => typeof a === 'string' && ADDRESS.test(a))
      .reduceRight<string[]>((list, a) => addRecentFundedClinic(list, a), []);
  } catch {
    return [];
  }
}

function snapshot(): string {
  if (typeof window === 'undefined') return '';
  return getStorageItem(STORAGE_KEY) ?? '';
}

/** The stored list, newest first. */
export function getRecentFundedClinics(): string[] {
  return parseRecentFundedClinics(snapshot());
}

/** Records a clinic that was just funded. Never throws. */
export function rememberFundedClinic(address: string): void {
  if (typeof window === 'undefined' || !ADDRESS.test(address)) return;
  const next = addRecentFundedClinic(getRecentFundedClinics(), address);
  if (setStorageItem(STORAGE_KEY, JSON.stringify(next))) {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
}

/** Forgets every recently funded clinic. */
export function clearRecentFundedClinics(): void {
  if (typeof window === 'undefined') return;
  removeStorageItem(STORAGE_KEY);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/**
 * The list as React state, empty during SSR and the first client render.
 * Subscribed through the raw string so an unchanged list keeps its identity.
 */
export function useRecentFundedClinics(): string[] {
  const raw = useSyncExternalStore(subscribe, snapshot, () => '');
  return parseCache(raw);
}

let cachedRaw: string | null = null;
let cachedList: string[] = [];

function parseCache(raw: string): string[] {
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedList = parseRecentFundedClinics(raw);
  }
  return cachedList;
}
