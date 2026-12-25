'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { Alert, Card, Empty } from '@/components/ui';
import { Skeleton } from '@/components/Skeleton';
import {
  filterMapClinics,
  type ClinicMapAvailability,
} from '@/lib/clinic-map';
import { useProviders } from '@/lib/hooks';
import { providerLocation } from '@/lib/api';

const ClinicMap = dynamic(
  () => import('@/components/ClinicMap').then((module) => module.ClinicMap),
  {
    ssr: false,
    loading: () => <Skeleton className="h-[min(70vh,48rem)] min-h-96 w-full rounded-xl" />,
  },
);

export default function ClinicMapPage() {
  const { providers, isLoading, error } = useProviders({ status: 'Active' });
  const [search, setSearch] = useState('');
  const [serviceCode, setServiceCode] = useState('');
  const [availability, setAvailability] =
    useState<ClinicMapAvailability>('all');

  const services = useMemo(() => {
    const unique = new Map<number, string>();
    for (const provider of providers) {
      for (const service of provider.services) {
        if (service.active !== false) unique.set(service.code, service.label);
      }
    }
    return [...unique].sort((a, b) => a[1].localeCompare(b[1]));
  }, [providers]);

  const filtered = useMemo(
    () => filterMapClinics(providers, { query: search, serviceCode, availability }),
    [availability, providers, search, serviceCode],
  );

  const located = useMemo(
    () => filtered.filter((provider) => providerLocation(provider) !== null),
    [filtered],
  );
  const unlocated = useMemo(
    () => filtered.filter((provider) => providerLocation(provider) === null),
    [filtered],
  );

  return (
    <main className="space-y-5">
      <header className="space-y-2">
        <Link
          href="/"
          className="text-sm font-medium text-[var(--color-brand)] underline underline-offset-2"
        >
          &larr; Clinic directory
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Clinic map</h1>
        <p className="max-w-3xl text-sm text-[var(--color-ink-soft)]">
          Search clinics by name or service. Nearby clinics are grouped on the
          map; zoom in to see individual locations. Clinics without published
          coordinates remain in the list below.
        </p>
      </header>

      <Card className="grid gap-3 p-4 sm:grid-cols-3">
        <label className="space-y-1">
          <span className="text-xs font-medium">Search</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Clinic, country, or service"
            className="h-11 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 text-sm"
          />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-medium">Service type</span>
          <select
            value={serviceCode}
            onChange={(event) => setServiceCode(event.target.value)}
            className="h-11 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 text-sm"
          >
            <option value="">All services</option>
            {services.map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-xs font-medium">Service availability</span>
          <select
            value={availability}
            onChange={(event) =>
              setAvailability(event.target.value as ClinicMapAvailability)
            }
            className="h-11 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 text-sm"
          >
            <option value="all">Any availability</option>
            <option value="available">Has available services</option>
            <option value="unavailable">No available services</option>
          </select>
        </label>
      </Card>

      {error && <Alert>{error}</Alert>}
      {isLoading && !error && (
        <Skeleton className="h-[min(70vh,48rem)] min-h-96 w-full rounded-xl" />
      )}
      {!isLoading && !error && providers.length === 0 && (
        <Empty>No verified clinics are listed yet.</Empty>
      )}
      {!isLoading && !error && providers.length > 0 && filtered.length === 0 && (
        <Empty>No clinics match these filters.</Empty>
      )}

      {!isLoading && !error && located.length > 0 && (
        <section aria-label="Map of filtered clinics">
          <ClinicMap
            providers={located}
            className="relative z-0 h-[min(70vh,48rem)] min-h-96 w-full overflow-hidden rounded-xl border border-[var(--color-line)] bg-[var(--color-canvas)]"
          />
          <p className="mt-2 text-xs text-[var(--color-ink-soft)]">
            {located.length} {located.length === 1 ? 'clinic' : 'clinics'} on
            the map
          </p>
        </section>
      )}

      {!isLoading && !error && unlocated.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Clinics without a location</h2>
          <ul className="divide-y divide-[var(--color-line)] rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)]">
            {unlocated.map((provider) => (
              <li key={provider.address} className="px-4 py-3">
                <Link
                  href={`/clinics/${encodeURIComponent(provider.address)}`}
                  className="font-medium text-[var(--color-brand)] underline underline-offset-2"
                >
                  {provider.name}
                </Link>
                <p className="text-xs text-[var(--color-ink-soft)]">
                  {provider.country}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
