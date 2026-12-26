import {
  getStorageItem,
  removeStorageItem,
  setStorageItem,
  STORAGE_KEYS,
} from './storage';

export type ClinicFormDraft = {
  name: string;
  country: string;
  code: string;
  label: string;
  price: string;
};

type DraftCollection = Record<string, ClinicFormDraft>;

function normalizedAddress(walletAddress: string): string {
  return walletAddress.trim().toLowerCase();
}

function readDrafts(): DraftCollection {
  const raw = getStorageItem(STORAGE_KEYS.CLINIC_FORM_DRAFTS);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      return {};
    return parsed as DraftCollection;
  } catch {
    removeStorageItem(STORAGE_KEYS.CLINIC_FORM_DRAFTS);
    return {};
  }
}

export function loadClinicFormDraft(
  walletAddress: string,
): ClinicFormDraft | null {
  if (typeof window === 'undefined' || !walletAddress.trim()) return null;
  const drafts = readDrafts();
  try {
    const draft = drafts[normalizedAddress(walletAddress)] as
      | Record<string, unknown>
      | undefined;
    if (!draft) return null;
    if (
      typeof draft.name !== 'string' ||
      typeof draft.country !== 'string' ||
      typeof draft.code !== 'string' ||
      typeof draft.label !== 'string' ||
      typeof draft.price !== 'string'
    ) {
      return null;
    }
    return {
      name: draft.name.slice(0, 120),
      country: draft.country.slice(0, 2).toUpperCase(),
      code: draft.code.slice(0, 10).replace(/\D/g, ''),
      label: draft.label.slice(0, 120),
      price: draft.price.slice(0, 32),
    };
  } catch {
    return null;
  }
}

export function saveClinicFormDraft(
  walletAddress: string,
  draft: ClinicFormDraft,
): boolean {
  if (typeof window === 'undefined' || !walletAddress.trim()) return false;
  try {
    const normalized: ClinicFormDraft = {
      name: draft.name.slice(0, 120),
      country: draft.country.slice(0, 2).toUpperCase(),
      code: draft.code.slice(0, 10).replace(/\D/g, ''),
      label: draft.label.slice(0, 120),
      price: draft.price.slice(0, 32),
    };
    const drafts = readDrafts();
    const key = normalizedAddress(walletAddress);
    if (Object.values(normalized).every((value) => value === '')) {
      delete drafts[key];
    } else {
      drafts[key] = normalized;
    }
    return Object.keys(drafts).length === 0
      ? removeStorageItem(STORAGE_KEYS.CLINIC_FORM_DRAFTS)
      : setStorageItem(
          STORAGE_KEYS.CLINIC_FORM_DRAFTS,
          JSON.stringify(drafts),
        );
  } catch {
    return false;
  }
}

export function clearClinicFormDraft(walletAddress: string): boolean {
  if (typeof window === 'undefined' || !walletAddress.trim()) return false;
  try {
    const drafts = readDrafts();
    delete drafts[normalizedAddress(walletAddress)];
    return Object.keys(drafts).length === 0
      ? removeStorageItem(STORAGE_KEYS.CLINIC_FORM_DRAFTS)
      : setStorageItem(
          STORAGE_KEYS.CLINIC_FORM_DRAFTS,
          JSON.stringify(drafts),
        );
  } catch {
    return false;
  }
}
