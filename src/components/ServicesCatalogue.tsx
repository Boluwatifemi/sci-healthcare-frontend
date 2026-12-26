'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';

import { LocalEstimate } from '@/components/LocalEstimate';
import { useServices } from '@/lib/hooks';
import { formatCount, formatUsdc } from '@/lib/amounts';
import { Alert, Button, Card, Empty } from '@/components/ui';
import { SkeletonCard } from '@/components/Skeleton';
import { useLocaleContext } from '@/i18n/LocaleContext';

export function ServicesCatalogue() {
  const { t, locale } = useLocaleContext();
  const [query, setQuery] = useState('');
  const queryRef = useRef('');

  const { services, isLoading: loading, error } = useServices();

  // Search state lives in the URL (written via the History API) so a filtered
  // catalogue survives a reload, mirroring the clinic directory on /.
  useEffect(() => {
    const sync = () => {
      const next = window.location.search.replace(/^\?/, '');
      queryRef.current = next;
      setQuery(next);
    };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const searchParams = useMemo(() => new URLSearchParams(query), [query]);
  const searchTerm = (searchParams.get('q') ?? '').trim().toLowerCase();
  const visible = useMemo(
    () =>
      services.filter((s) =>
        s.labels.some((label) => label.toLowerCase().includes(searchTerm)),
      ),
    [services, searchTerm],
  );
  const filtering = searchTerm.length > 0;

  function writeParams(update: (params: URLSearchParams) => void) {
    const params = new URLSearchParams(queryRef.current);
    update(params);
    const next = params.toString();
    queryRef.current = next;
    setQuery(next);
    window.history.replaceState(
      window.history.state,
      '',
      next ? `${window.location.pathname}?${next}` : window.location.pathname,
    );
  }

  function setParam(value: string) {
    writeParams((params) => {
      if (!value) params.delete('q');
      else params.set('q', value);
    });
  }

  function clearFilters() {
    writeParams((params) => {
      params.delete('q');
    });
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{t('services.catalogueTitle')}</h2>
      </div>

      <div
        role="search"
        className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_12rem]"
      >
        <label className="block">
          <span className="sr-only">{t('services.searchLabel')}</span>
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setParam(e.target.value)}
            placeholder={t('services.searchPlaceholder')}
            className="h-11 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 text-sm"
          />
        </label>
      </div>

      {filtering && !loading && !error && (
        <p className="text-xs text-[var(--color-ink-soft)]">
          {t('services.showing', {
            shown: formatCount(visible.length, locale),
            total: formatCount(services.length, locale),
            count: services.length,
          })}
        </p>
      )}

      {error && <Alert>{error}</Alert>}
      {loading && !error && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      )}

      {!loading && !error && services.length === 0 && (
        <Empty
          title={t('services.emptyTitle')}
          description={t('services.emptyDescription')}
          action={
            <Link
              href="/clinic"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--color-brand)] px-4 py-2 text-sm font-medium text-[var(--color-brand-text)] transition hover:opacity-90 max-sm:min-h-11"
            >
              {t('services.listService')}
            </Link>
          }
        />
      )}

      {!loading && !error && services.length > 0 && visible.length === 0 && (
        <Empty
          title={t('services.noMatchTitle')}
          description={t('services.noMatchDescription')}
          action={
            <Button variant="ghost" onClick={clearFilters}>
              {t('services.clearSearch')}
            </Button>
          }
        />
      )}

      {!loading && !error && visible.length > 0 && (
        <div className="density-list grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((s) => (
            <ServiceCard key={s.code} service={s} />
          ))}
        </div>
      )}
    </section>
  );
}

function ServiceCard({
  service: s,
}: {
  service: {
    code: number;
    labels: string[];
    clinicCount: number;
    minPrice: string;
    maxPrice: string;
    minPriceDisplay: string;
    maxPriceDisplay: string;
  };
}) {
  const { t, locale } = useLocaleContext();

  return (
    <Link href={`/services/${s.code}`}>
      <Card className="density-row h-full p-4 transition hover:border-[var(--color-brand)] sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-medium break-words text-[var(--color-ink)]">
              {s.labels.join(' · ')}
            </h3>
            <p className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
              {t('services.clinicCount', { count: s.clinicCount })}
            </p>
          </div>
          <span className="flex shrink-0 flex-col items-end">
            <span className="mono text-sm font-medium">
              ${formatUsdc(s.minPrice, locale)}
            </span>
            <LocalEstimate amount={s.minPrice} />
          </span>
            <LocalEstimate amount={s.minPrice} />
        </div>

        <div className="mt-4 border-t border-[var(--color-line)] pt-3">
          <p className="text-xs text-[var(--color-ink-soft)]">
            {t('services.priceRange')}{' '}
            <span className="text-[var(--color-ink)]">
              ${formatUsdc(s.minPrice, locale)} – ${formatUsdc(s.maxPrice, locale)}
            </span>{' '}
            <LocalEstimate amount={s.minPrice} max={s.maxPrice} />
          </p>
        </div>

        <p className="mt-3 text-xs text-[var(--color-brand)] font-medium underline underline-offset-2 hover:opacity-80">
          {t('services.compareClinics')}
        </p>
      </Card>
    </Link>
  );
}
