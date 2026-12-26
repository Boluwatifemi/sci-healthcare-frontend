// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MAX_RECENT_FUNDED_CLINICS,
  addRecentFundedClinic,
  clearRecentFundedClinics,
  getRecentFundedClinics,
  parseRecentFundedClinics,
  rememberFundedClinic,
} from './recent-clinics';
import { STORAGE_KEYS, STORAGE_REGISTRY, clearAppStorage } from './storage';

/** A syntactically valid, distinct StrKey-shaped address per `n` (0–675). */
const clinic = (n: number) =>
  `G${'A'.repeat(53)}${String.fromCharCode(65 + Math.floor(n / 26))}${String.fromCharCode(65 + (n % 26))}`;

const A = clinic(1);
const B = clinic(2);
const C = clinic(3);

describe('recent funded clinics (#504)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('builds valid test addresses', () => {
    expect(A).toMatch(/^G[A-Z2-7]{55}$/);
    expect(new Set([A, B, C]).size).toBe(3);
  });

  it('puts the latest clinic first and removes its older entry', () => {
    expect(addRecentFundedClinic([A, B, C], B)).toEqual([B, A, C]);
  });

  it(`keeps only the ${MAX_RECENT_FUNDED_CLINICS} most recent`, () => {
    const many = Array.from({ length: MAX_RECENT_FUNDED_CLINICS }, (_, i) => clinic(i + 10));
    const next = addRecentFundedClinic(many, A);
    expect(next).toHaveLength(MAX_RECENT_FUNDED_CLINICS);
    expect(next[0]).toBe(A);
    expect(next).not.toContain(many[MAX_RECENT_FUNDED_CLINICS - 1]);
  });

  it('ignores anything that is not a Stellar address', () => {
    expect(addRecentFundedClinic([A], 'not-an-address')).toEqual([A]);
    expect(addRecentFundedClinic([A], `${A.slice(0, -1)}1`)).toEqual([A]);
    rememberFundedClinic('<script>');
    expect(getRecentFundedClinics()).toEqual([]);
  });

  it('reads corrupt or foreign storage as an empty list', () => {
    expect(parseRecentFundedClinics(null)).toEqual([]);
    expect(parseRecentFundedClinics('{')).toEqual([]);
    expect(parseRecentFundedClinics('{"a":1}')).toEqual([]);
    expect(parseRecentFundedClinics(JSON.stringify([A, 7, 'x', B, A]))).toEqual([A, B]);
  });

  it('remembers funded clinics newest first across reads', () => {
    rememberFundedClinic(A);
    rememberFundedClinic(B);
    rememberFundedClinic(A);
    expect(getRecentFundedClinics()).toEqual([A, B]);
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEYS.RECENT_FUNDED_CLINICS)!)).toEqual([A, B]);
  });

  it('notifies subscribers when the list changes', () => {
    const listener = vi.fn();
    window.addEventListener('sci-recent-funded-clinics-change', listener);
    rememberFundedClinic(A);
    clearRecentFundedClinics();
    window.removeEventListener('sci-recent-funded-clinics-change', listener);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('clears on its own and with the rest of the local data', () => {
    rememberFundedClinic(A);
    clearRecentFundedClinics();
    expect(getRecentFundedClinics()).toEqual([]);

    rememberFundedClinic(B);
    expect(STORAGE_REGISTRY.map((entry) => entry.key)).toContain(
      STORAGE_KEYS.RECENT_FUNDED_CLINICS,
    );
    clearAppStorage();
    expect(getRecentFundedClinics()).toEqual([]);
  });

  it('stores nothing but public addresses', () => {
    rememberFundedClinic(A);
    const raw = window.localStorage.getItem(STORAGE_KEYS.RECENT_FUNDED_CLINICS)!;
    expect(JSON.parse(raw)).toEqual([A]);
  });

  it('does not throw when storage is unavailable', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => rememberFundedClinic(A)).not.toThrow();
    spy.mockRestore();
  });
});
