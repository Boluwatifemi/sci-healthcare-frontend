/**
 * Rendering-safe helpers for user- and API-supplied text (#578).
 *
 * React escapes text children automatically, so ordinary `<p>{name}</p>`
 * output is already safe. These helpers cover the two places that need more:
 *
 * - raw HTML strings (Leaflet popups and any future template): `escapeHtml`
 *   escapes every HTML-significant character;
 * - link destinations from metadata: `safeExternalUrl` allows only absolute
 *   HTTP(S) URLs without embedded credentials.
 *
 * `sanitisePlainText` trims user-entered text and removes control characters
 * that can be used to spoof or break a line of UI copy.
 */

/** Escapes a string for interpolation into an HTML template. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Removes C0/C1 control characters and bidi overrides from display text. */
export function sanitisePlainText(value: string, maxLength = 500): string {
  const withoutControls = value
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return withoutControls.slice(0, Math.max(0, maxLength));
}

/** Only absolute HTTP(S) URLs without credentials are safe as links. */
export function safeExternalUrl(value: unknown): URL | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  try {
    const url = new URL(value.trim());
    if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      url.username !== '' ||
      url.password !== ''
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}
