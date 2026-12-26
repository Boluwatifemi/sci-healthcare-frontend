// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  cleanFilters,
  getPresets,
  MAX_PRESETS,
  parsePresets,
  removePreset,
  savePreset,
} from './filter-presets';
import { clearLocalData, serialiseLocalData } from './local-data';
import { STORAGE_KEYS } from './storage';

beforeEach(() => window.localStorage.clear());

describe('filter presets (#515)', () => {
  it('persists a preset per list', () => {
    expect(
      savePreset('directory', ' Lagos ', { q: 'dental', country: 'NG' }),
    ).toBe('saved');
    expect(getPresets('directory')).toEqual([
      { name: 'Lagos', filters: { q: 'dental', country: 'NG' } },
    ]);
    expect(getPresets('my-vouchers')).toEqual([]);
    // What a later visit would read back.
    const raw = window.localStorage.getItem(STORAGE_KEYS.FILTER_PRESETS);
    expect(parsePresets(raw).directory).toHaveLength(1);
  });

  it('keeps only the filters the list understands', () => {
    expect(
      cleanFilters('my-vouchers', {
        status: 'Funded',
        clinic: '',
        sort: null,
        utm: 'x',
      }),
    ).toEqual({ status: 'Funded' });
  });

  it('keeps the date, amount and service filters of both voucher lists', () => {
    const advanced = {
      fromDate: '2026-01-01',
      toDate: '2026-02-01',
      minAmount: '1',
      maxAmount: '20',
      serviceCode: '101',
    };
    expect(cleanFilters('my-vouchers', advanced)).toEqual(advanced);
    expect(cleanFilters('clinic-desk', advanced)).toEqual(advanced);
    expect(cleanFilters('directory', advanced)).toEqual({});
  });

  it('replaces a preset of the same name, ignoring case', () => {
    savePreset('directory', 'Home', { country: 'NG' });
    expect(savePreset('directory', 'home', { country: 'KE' })).toBe('updated');
    expect(getPresets('directory')).toEqual([
      { name: 'home', filters: { country: 'KE' } },
    ]);
  });

  it('refuses a blank name, no filters, and more than the limit', () => {
    expect(savePreset('directory', '  ', { q: 'a' })).toBe('failed');
    expect(savePreset('directory', 'Nothing', { q: ' ' })).toBe('failed');
    for (let i = 0; i < MAX_PRESETS; i += 1)
      savePreset('directory', `p${i}`, { q: `${i}` });
    expect(savePreset('directory', 'one more', { q: 'x' })).toBe('full');
    expect(savePreset('directory', 'p0', { q: 'new' })).toBe('updated');
  });

  it('removes one preset and leaves the rest', () => {
    savePreset('directory', 'a', { q: 'a' });
    savePreset('directory', 'b', { q: 'b' });
    removePreset('directory', 'a');
    expect(getPresets('directory').map((p) => p.name)).toEqual(['b']);
  });

  it('ignores damaged or foreign storage', () => {
    expect(parsePresets('{nope')).toEqual({});
    expect(parsePresets('[]')).toEqual({});
    expect(
      parsePresets(
        JSON.stringify({
          directory: [
            null,
            { name: 'x' },
            { name: 'ok', filters: { q: 'a', bad: 1 } },
          ],
          unknown: [{ name: 'y', filters: { q: 'a' } }],
        }),
      ),
    ).toEqual({ directory: [{ name: 'ok', filters: { q: 'a' } }] });
  });

  it('reports blocked storage', () => {
    const blocked = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('blocked');
      });
    expect(savePreset('directory', 'a', { q: 'a' })).toBe('failed');
    blocked.mockRestore();
  });
});

describe('local data export and clear (#515)', () => {
  it('exports and clears the shortcuts, and nothing else', () => {
    savePreset('directory', 'Lagos', { q: 'dental' });
    window.localStorage.setItem(STORAGE_KEYS.FAVOURITES, '["GCLINIC"]');
    window.localStorage.setItem(
      STORAGE_KEYS.SAVED_PATIENTS,
      '[{"key":"secret"}]',
    );
    window.localStorage.setItem(STORAGE_KEYS.PASSKEY_ID, 'credential');

    const exported = serialiseLocalData(new Date(0));
    expect(JSON.parse(exported)).toEqual({
      app: 'sci-healthcare',
      exportedAt: '1970-01-01T00:00:00.000Z',
      filterPresets: {
        directory: [{ name: 'Lagos', filters: { q: 'dental' } }],
      },
      favouriteClinics: ['GCLINIC'],
      recentVouchers: null,
    });
    expect(exported).not.toContain('secret');

    expect(clearLocalData()).toBe(true);
    expect(getPresets('directory')).toEqual([]);
    expect(window.localStorage.getItem(STORAGE_KEYS.FAVOURITES)).toBeNull();
    expect(window.localStorage.getItem(STORAGE_KEYS.SAVED_PATIENTS)).toContain(
      'secret',
    );
    expect(window.localStorage.getItem(STORAGE_KEYS.PASSKEY_ID)).toBe(
      'credential',
    );
  });
});
