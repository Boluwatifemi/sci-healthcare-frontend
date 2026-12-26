'use client';

import { useLocaleContext } from '@/i18n/LocaleContext';
import { safeExternalUrl } from '@/lib/sanitize';

export function ClinicMetadataLink({
  label,
  destination,
}: {
  label: string;
  destination: URL | null;
}) {
  const { t } = useLocaleContext();
  const safeDestination = safeExternalUrl(destination?.href);
  if (!safeDestination) return null;

  return (
    <a
      href={safeDestination.href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      aria-label={`${label}: ${safeDestination.hostname}`}
      onClick={(event) => {
        if (
          safeDestination.origin !== window.location.origin &&
          !window.confirm(
            t('clinic.externalLinkConfirm', { host: safeDestination.hostname }),
          )
        ) {
          event.preventDefault();
        }
      }}
      className="flex items-center justify-between gap-3 rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm hover:bg-[var(--color-canvas)]"
    >
      <span>{label}</span>
      <span className="mono text-end break-all text-[var(--color-ink-soft)]">
        {safeDestination.hostname}
      </span>
    </a>
  );
}
