/**
 * Presence proof for a voucher (#285).
 *
 * A funder can require the clinic to show a code at the desk. The browser
 * generates a secret, commits only `SHA-256(secret)` to the contract, and the
 * patient carries the secret on their voucher pass. The clinic's claim reveals
 * it with `claim_with_proof`.
 *
 * Nothing here talks to the API. The secret lives in this browser (or in the
 * QR the patient brings) and never leaves it.
 */

import {
  getStorageItem,
  setStorageItem,
  STORAGE_KEY_PREFIXES,
} from './storage';
import { subtleCrypto } from './web-crypto';

const SECRET_BYTES = 16;
const SECRET_STORAGE_PREFIX = STORAGE_KEY_PREFIXES.PRESENCE_SECRET;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** A fresh, unguessable presence secret as 32 lowercase hex characters. */
export function generatePresenceSecret(): string {
  const bytes = new Uint8Array(SECRET_BYTES);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

/** `SHA-256(secret)` as a 64-character hex commitment. */
export async function presenceCommitment(secretHex: string): Promise<string> {
  const clean = secretHex.startsWith('0x') ? secretHex.slice(2) : secretHex;
  if (!/^[0-9a-fA-F]+$/.test(clean) || clean.length === 0) {
    throw new Error('Presence secret must be hexadecimal');
  }
  const bytes = Uint8Array.from(clean.match(/.{2}/g) ?? [], (pair) =>
    parseInt(pair, 16),
  );
  const digest = await subtleCrypto().digest('SHA-256', bytes);
  return toHex(new Uint8Array(digest));
}

/**
 * The QR payload for a pass that carries a presence secret. Deliberately not
 * a URL: the secret stays out of addresses, history and analytics.
 */
export function presenceQrPayload(voucherId: string, secret: string): string {
  return `sci-healthcare:presence:${voucherId}:${secret}`;
}

/** Hex characters in a presence code as this app generates it. */
export const PRESENCE_CODE_LENGTH = SECRET_BYTES * 2;

/**
 * A presence code typed at the desk (#490), normalised to the form a scanned
 * pass carries: lowercase hex, without the spaces or dashes a clerk may add
 * while copying it off a printed pass. Null unless it is exactly the length
 * this app generates, so a dropped or doubled character is caught at the desk
 * rather than by a failed claim.
 */
export function normalisePresenceCode(input: string): string | null {
  const clean = input.replace(/[\s-]/g, '').replace(/^0x/i, '').toLowerCase();
  if (clean.length !== PRESENCE_CODE_LENGTH) return null;
  return /^[0-9a-f]+$/.test(clean) ? clean : null;
}

/** Parses a presence payload scanned at the clinic desk. */
export function parsePresenceQrPayload(
  value: string,
): { voucherId: string; secret: string } | null {
  const match = /^sci-healthcare:presence:([0-9]+):([0-9a-fA-F]+)$/.exec(
    value.trim(),
  );
  if (!match) return null;
  return { voucherId: match[1]!, secret: match[2]!.toLowerCase() };
}

/** Remember a secret locally so its funder can print the pass again. */
export function savePresenceSecret(voucherId: string, secret: string): void {
  // With storage disabled, the QR shown right after funding still works.
  setStorageItem(`${SECRET_STORAGE_PREFIX}${voucherId}`, secret);
}

export function getPresenceSecret(voucherId: string): string | null {
  return getStorageItem(`${SECRET_STORAGE_PREFIX}${voucherId}`);
}

/**
 * Codes scanned from a patient's pass, waiting for the claim screen. Held in
 * memory only: the desk opens the voucher with an in-app navigation, and a
 * shared clinic computer should not keep the code afterwards. A reload
 * forgets it, and the clerk can scan again or type it.
 */
const scannedCodes = new Map<string, string>();

export function saveScannedPresenceCode(voucherId: string, secret: string): void {
  scannedCodes.set(voucherId, secret);
}

export function getScannedPresenceCode(voucherId: string): string | null {
  return scannedCodes.get(voucherId) ?? null;
}
