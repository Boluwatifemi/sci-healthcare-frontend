'use client';

import type { Provider } from '@/lib/api';
import { formatDate } from '@/lib/amounts';
import { clinicMetadataUrl } from '@/lib/clinic-metadata';

import { ClinicMetadataLink } from './ClinicMetadataLink';

/**
 * What an administrator needs to decide on a pending clinic: when it applied,
 * the services it lists, and the website and contact it submitted. Links go
 * through ClinicMetadataLink, so only plain http(s) URLs are clickable and each
 * asks before leaving the app. A clinic that submitted nothing says so, rather
 * than looking like a page that failed to load.
 */
export function ProviderReviewDetails({ provider }: { provider: Provider }) {
  const website = clinicMetadataUrl(provider.metadata?.website);
  const contact = clinicMetadataUrl(provider.metadata?.contact);
  const contactText = provider.metadata?.contact?.trim();
  const services = provider.services ?? [];

  return (
    <dl className="mt-2 space-y-1 text-sm text-[var(--color-ink-soft)]">
      <div className="flex gap-2">
        <dt className="font-medium">Applied</dt>
        <dd>{formatDate(provider.registeredAt)}</dd>
      </div>
      <div className="flex gap-2">
        <dt className="font-medium">Services</dt>
        <dd>
          {services.length ? services.map((s) => s.label).join(', ') : 'None listed'}
        </dd>
      </div>
      {website || contact ? (
        <div className="grid gap-2 pt-1 sm:max-w-md">
          <ClinicMetadataLink label="Website" destination={website} />
          <ClinicMetadataLink label="Contact" destination={contact} />
        </div>
      ) : (
        <div className="flex gap-2">
          <dt className="font-medium">Documents</dt>
          <dd>
            {contactText
              ? `Contact (not a web link): ${contactText}`
              : 'No website or contact submitted'}
          </dd>
        </div>
      )}
    </dl>
  );
}
