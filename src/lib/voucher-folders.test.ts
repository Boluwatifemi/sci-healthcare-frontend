// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';

import { readVoucherFolders, writeVoucherFolders } from './voucher-folders';
import { STORAGE_KEYS } from './storage';

afterEach(() => {
  localStorage.removeItem(STORAGE_KEYS.VOUCHER_FOLDERS);
});

describe('voucher folders', () => {
  it('keeps folders separate by funder and ignores assignments to deleted folders', () => {
    writeVoucherFolders('Gfundera', {
      folders: ['Family care', 'Clinic visits'],
      assignments: { '101': 'Family care', '102': 'Removed folder' },
    });

    expect(readVoucherFolders('Gfundera')).toEqual({
      folders: ['Family care', 'Clinic visits'],
      assignments: { '101': 'Family care' },
    });
    expect(readVoucherFolders('Gfunderb')).toEqual({
      folders: [],
      assignments: {},
    });
  });

  it('recovers safely from malformed local data', () => {
    localStorage.setItem(STORAGE_KEYS.VOUCHER_FOLDERS, '{invalid');
    expect(readVoucherFolders('Gfundera')).toEqual({
      folders: [],
      assignments: {},
    });
  });
});
