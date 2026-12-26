// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_DENSITY,
  DENSITY_INIT_SCRIPT,
  getDensity,
  parseDensity,
  setDensity,
} from './density';
import { STORAGE_KEYS, STORAGE_REGISTRY, clearAppStorage } from './storage';

describe('density (#502)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.density;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('defaults to comfortable', () => {
    expect(DEFAULT_DENSITY).toBe('comfortable');
    expect(getDensity()).toBe('comfortable');
  });

  it('reads anything but "compact" as the default', () => {
    expect(parseDensity('compact')).toBe('compact');
    expect(parseDensity('comfortable')).toBe('comfortable');
    expect(parseDensity('tiny')).toBe('comfortable');
    expect(parseDensity(null)).toBe('comfortable');
  });

  it('persists compact and applies it to <html>', () => {
    setDensity('compact');
    expect(window.localStorage.getItem(STORAGE_KEYS.DENSITY)).toBe('compact');
    expect(document.documentElement.dataset.density).toBe('compact');
    expect(getDensity()).toBe('compact');
  });

  it('stores nothing for comfortable, so it matches cleared site data', () => {
    setDensity('compact');
    setDensity('comfortable');
    expect(window.localStorage.getItem(STORAGE_KEYS.DENSITY)).toBeNull();
    expect(document.documentElement.dataset.density).toBe('comfortable');
    expect(getDensity()).toBe('comfortable');
  });

  it('notifies subscribers in the same tab', () => {
    const listener = vi.fn();
    window.addEventListener('sci-density-change', listener);
    setDensity('compact');
    window.removeEventListener('sci-density-change', listener);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('falls back to the default when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage unavailable');
    });
    expect(getDensity()).toBe('comfortable');
  });

  it('is registered, so clearing local data resets it', () => {
    expect(STORAGE_REGISTRY.map((entry) => entry.key)).toContain(
      STORAGE_KEYS.DENSITY,
    );
    setDensity('compact');
    clearAppStorage();
    expect(getDensity()).toBe('comfortable');
  });
});

describe('density init script', () => {
  // Resolved from the project root: under jsdom `import.meta.url` is not a
  // file: URL, so the theme test's `new URL(…, import.meta.url)` cannot be used.
  const served = readFileSync(join(process.cwd(), 'public/density-init.js'), 'utf8').trimEnd();

  it('is served verbatim as public/density-init.js', () => {
    expect(served).toBe(DENSITY_INIT_SCRIPT);
  });

  it('cannot throw when storage is unavailable', () => {
    expect(served.startsWith('try{')).toBe(true);
    expect(served.endsWith('}catch{}')).toBe(true);
  });

  it('applies a stored compact choice before paint', () => {
    window.localStorage.setItem(STORAGE_KEYS.DENSITY, 'compact');
    delete document.documentElement.dataset.density;
    new Function(served)();
    expect(document.documentElement.dataset.density).toBe('compact');
  });

  it('leaves the default layout untouched otherwise', () => {
    window.localStorage.removeItem(STORAGE_KEYS.DENSITY);
    delete document.documentElement.dataset.density;
    new Function(served)();
    expect(document.documentElement.dataset.density).toBeUndefined();
  });
});
