import { safeExternalUrl } from './sanitize';

/**
 * Parses a clinic-supplied metadata URL. Only absolute HTTP(S) URLs without
 * credentials are safe to expose as navigable links.
 */
export function clinicMetadataUrl(value: unknown): URL | null {
  return safeExternalUrl(value);
}
