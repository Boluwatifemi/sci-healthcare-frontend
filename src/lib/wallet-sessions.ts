import { useSyncExternalStore } from 'react';

import { getStorageItem, setStorageItem, STORAGE_KEYS } from './storage';

const MAX_ACTIVITY_EVENTS = 20;
const listeners = new Set<() => void>();

export type WalletActivityEvent = {
  id: string;
  type: 'connected' | 'disconnected';
  walletName: string;
  at: string;
};

function isWalletActivityEvent(value: unknown): value is WalletActivityEvent {
  if (!value || typeof value !== 'object') return false;
  const event = value as Partial<WalletActivityEvent>;
  return (
    typeof event.id === 'string' &&
    (event.type === 'connected' || event.type === 'disconnected') &&
    typeof event.walletName === 'string' &&
    typeof event.at === 'string' &&
    Number.isFinite(Date.parse(event.at))
  );
}

function parseWalletActivity(stored: string | null): WalletActivityEvent[] {
  if (!stored) return [];

  try {
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isWalletActivityEvent).slice(0, MAX_ACTIVITY_EVENTS);
  } catch {
    return [];
  }
}

export function readWalletActivity(): WalletActivityEvent[] {
  return parseWalletActivity(getStorageItem(STORAGE_KEYS.WALLET_ACTIVITY));
}

function getSnapshot(): string {
  return getStorageItem(STORAGE_KEYS.WALLET_ACTIVITY) ?? '[]';
}

function getServerSnapshot(): string {
  return '[]';
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEYS.WALLET_ACTIVITY) listener();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

export function useWalletActivity(): WalletActivityEvent[] {
  const stored = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  return parseWalletActivity(stored);
}

/** Records metadata only; wallet addresses, signatures, and patient data stay out. */
export function recordWalletActivity(
  type: WalletActivityEvent['type'],
  walletName: string,
  at = new Date(),
): boolean {
  const id = `${at.getTime()}-${Math.random().toString(36).slice(2, 8)}`;
  const event: WalletActivityEvent = {
    id,
    type,
    walletName,
    at: at.toISOString(),
  };
  const saved = setStorageItem(
    STORAGE_KEYS.WALLET_ACTIVITY,
    JSON.stringify([event, ...readWalletActivity()].slice(0, MAX_ACTIVITY_EVENTS)),
  );
  if (saved) listeners.forEach((listener) => listener());
  return saved;
}
