'use client';

import { useSyncExternalStore } from 'react';

import {
  getStorageItem,
  removeStorageItem,
  setStorageItem,
  STORAGE_KEYS,
} from './storage';

/**
 * The name a visitor gave this device (#509).
 *
 * Saved keys live in one browser's storage, and the app has no accounts, so
 * "where are my keys?" can only be answered one device at a time. The name is
 * what lets someone with a clinic tablet and a phone tell which one they are
 * looking at before they forget its keys. It stays in this browser.
 */

/** Long enough for "Front desk tablet, Ikeja", short enough for one line. */
export const DEVICE_NAME_MAX = 40;

const DEVICE_NAME_CHANGED = 'sci:device-name-changed';

/** Trimmed, with runs of whitespace collapsed, and clipped to the limit. */
export function cleanDeviceName(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, DEVICE_NAME_MAX).trim();
}

/** The saved name, or an empty string when the device has none. */
export function getDeviceName(): string {
  return cleanDeviceName(getStorageItem(STORAGE_KEYS.DEVICE_NAME) ?? '');
}

/** Saves the name; an empty one removes it. False when storage is blocked. */
export function setDeviceName(value: string): boolean {
  const name = cleanDeviceName(value);
  const saved = name
    ? setStorageItem(STORAGE_KEYS.DEVICE_NAME, name)
    : removeStorageItem(STORAGE_KEYS.DEVICE_NAME);
  if (saved) window.dispatchEvent(new Event(DEVICE_NAME_CHANGED));
  return saved;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('storage', onChange);
  window.addEventListener(DEVICE_NAME_CHANGED, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(DEVICE_NAME_CHANGED, onChange);
  };
}

export function useDeviceName(): string {
  return useSyncExternalStore(subscribe, getDeviceName, () => '');
}
