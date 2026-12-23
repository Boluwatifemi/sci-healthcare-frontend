/**
 * Keyboard shortcuts (#547).
 *
 * One table drives both the key handler and the help overlay, so a shortcut
 * that works is always a shortcut that is listed. Single keys are ignored in
 * text fields by the handler; `g` starts a two-key chord that must finish
 * within `CHORD_WINDOW_MS`.
 */

export const CHORD_WINDOW_MS = 1000;

/** `g` then one of these keys goes to the page. */
export const GO_TO: Record<string, { href: string; label: string }> = {
  h: { href: '/', label: 'Go to Clinics' },
  m: { href: '/my', label: 'Go to My vouchers' },
  c: { href: '/clinic', label: 'Go to Clinic desk' },
  s: { href: '/services', label: 'Go to Services' },
  t: { href: '/my/transactions', label: 'Go to Transactions' },
};

/** Vouchers are funded from the clinic pages, which the services list leads to. */
export const NEW_VOUCHER = {
  key: 'n',
  href: '/services',
  label: 'New voucher: find care to fund',
} as const;

/**
 * Where the second key of a `g` chord leads, or null when it is not a chord
 * key or the chord has timed out.
 */
export function chordDestination(key: string, elapsedMs: number): string | null {
  if (elapsedMs < 0 || elapsedMs > CHORD_WINDOW_MS) return null;
  return GO_TO[key.toLowerCase()]?.href ?? null;
}
