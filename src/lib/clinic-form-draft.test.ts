import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearClinicFormDraft,
  loadClinicFormDraft,
  saveClinicFormDraft,
} from './clinic-form-draft';

function createStorage(): Storage {
  const entries = new Map<string, string>();
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => {
      entries.delete(key);
    },
    clear: () => entries.clear(),
    key: (index) => [...entries.keys()][index] ?? null,
    get length() {
      return entries.size;
    },
  };
}

describe('clinic form drafts', () => {
  const wallet = 'GCLINIC11111111111111111111111111111111111111111111111111';
  let storage: Storage;

  beforeEach(() => {
    storage = createStorage();
    vi.stubGlobal('window', { localStorage: storage });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('restores safe clinic registration and service form fields', () => {
    const draft = {
      name: 'Ikeja Clinic',
      country: 'ng',
      code: '101',
      label: 'Outpatient consult',
      price: '12.50',
    };
    expect(saveClinicFormDraft(wallet, draft)).toBe(true);
    expect(loadClinicFormDraft(wallet)).toEqual({
      ...draft,
      country: 'NG',
    });
  });

  it('clears a saved form after successful submission', () => {
    saveClinicFormDraft(wallet, {
      name: 'Clinic',
      country: 'NG',
      code: '',
      label: '',
      price: '',
    });
    expect(clearClinicFormDraft(wallet)).toBe(true);
    expect(loadClinicFormDraft(wallet)).toBeNull();
  });

  it('drops malformed drafts instead of restoring partial data', () => {
    storage.setItem(
      'sci:clinic-form-drafts',
      JSON.stringify({ [wallet.toLowerCase()]: { name: 'Clinic' } }),
    );
    expect(loadClinicFormDraft(wallet)).toBeNull();
  });
});
