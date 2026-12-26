// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  cleanDeviceName,
  DEVICE_NAME_MAX,
  getDeviceName,
  setDeviceName,
} from './device-name';

beforeEach(() => {
  localStorage.clear();
});

describe('device name (#509)', () => {
  it('tidies whitespace and clips to the limit', () => {
    expect(cleanDeviceName('  Front   desk\ntablet ')).toBe(
      'Front desk tablet',
    );
    expect(cleanDeviceName('x'.repeat(200))).toHaveLength(DEVICE_NAME_MAX);
  });

  it('saves the name, and an empty one removes it', () => {
    expect(setDeviceName(' Clinic tablet ')).toBe(true);
    expect(getDeviceName()).toBe('Clinic tablet');
    expect(setDeviceName('   ')).toBe(true);
    expect(getDeviceName()).toBe('');
    expect(localStorage.getItem('sci:device-name')).toBeNull();
  });

  it('says so when the browser blocks storage', () => {
    const blocked = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('blocked');
      });
    expect(setDeviceName('Clinic tablet')).toBe(false);
    blocked.mockRestore();
  });
});
