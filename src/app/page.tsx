'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { LocalEstimate } from '@/components/LocalEstimate';
import { DetailLink } from '@/components/DetailLink';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';

import { providerLocation, type Provider } from '@/lib/api';
import { formatUsdc } from '@/lib/amounts';
import {
  clinicCountries,
  filterClinics,
  parseCountry,
} from '@/lib/clinic-filters';
import { useFavouriteClinics } from '@/lib/favourites';
import type { PresetFilters } from '@/lib/filter-presets';
import { useLiveUpdates, useProviders, useStats } from '@/lib/hooks';
import { useLowBandwidth } from '@/lib/low-bandwidth';
import { ClinicComparison } from '@/components/ClinicComparison';
import { useLocaleContext } from '@/i18n/LocaleContext';
import { DemoTour } from '@/components/DemoTour';
import { RecentFundedClinics } from '@/components/RecentFundedClinics';
import { GlossaryTerm } from '@/components/GlossaryTerm';
import { FilterPresets } from '@/components/FilterPresets';
import { Alert, Button, Card, Empty } from '@/components/ui';
import { Skeleton, SkeletonCard } from '@/components/Skeleton';
import { WidgetBoundary } from '@/components/WidgetBoundary';

/**
 * Leaflet is loaded only when the map view is opened. `ssr: false` keeps
 * Leaflet (which touches `window` at import time) off the server, and the
 * dynamic import keeps its CSS and JS out of the initial bundle.
 */
const ClinicMap = dynamic(
  () => import('@/components/ClinicMap').then((m) => m.ClinicMap),
  {
    ssr: false,
    loading: () => (
      <Skeleton className="h-96 w-full rounded-xl" />
    ),
  },
);

/**
 * Mounts the map only once its panel is close to the viewport (#339).
 *
 * Switching to the map view used to start the Leaflet chunk and the first
 * tiles immediately, even when the panel sat below the fold, so on a slow
 * connection they competed with the list the visitor came for. The panel now
 * renders a placeholder of the map's own height and the observer swaps in the
 * real map 200px before it scrolls into view, which keeps the layout stable
 * and makes scrolling — not the toggle — the thing that triggers the load.
 *
 * Low-data mode never reaches this component: the page forces the list view
 * below, so there is no tap-to-load path to add here.
 */
function DeferredClinicMap({ providers }: { providers: Provider[] }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [nearViewport, setNearViewport] = useState(false);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || nearViewport) return;
    // Without IntersectionObserver, load on the next tick rather than never.
    // Deferred so the fallback is not a synchronous state write in an effect,
    // which React renders twice.
    if (typeof IntersectionObserver === 'undefined') {
      const timer = setTimeout(() => setNearViewport(true), 0);
      return () => clearTimeout(timer);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting))
          setNearViewport(true);
      },
      { rootMargin: '200px 0px' },
    );
    observer.observe(panel);
    return () => observer.disconnect();
  }, [nearViewport]);

  return (
    <div ref={panelRef}>
      {nearViewport ? (
        <ClinicMap providers={providers} />
      ) : (
        <div
          className="relative flex h-80 w-full items-center justify-center overflow-hidden rounded-xl border border-[var(--color-line)] bg-[var(--color-canvas)] text-sm text-[var(--color-ink-soft)]"
          role="status"
        >
          The map loads as you scroll to it.
        </div>
      )}
    </div>
  );
}

type View = 'list' | 'map';

export default function HomePage() {
  const [view, setView] = useState<View>('list');
  // Offline is reported alongside the indexer's own errors, never instead of
  // them: a failed request still shows why it failed. This only covers the
  // case where the browser knows it is offline and the data layer has a
  // cached answer, so it would otherwise show stale clinics with no warning.
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    update();
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  const lowBandwidth = useLowBandwidth();
  const favourites = useFavouriteClinics();
  useLiveUpdates();

  // The map is the heaviest thing on this page: a Leaflet chunk plus one
  // raster tile per pan. In low-bandwidth mode (#75) the list is used
  // whatever the toggle says, so switching the mode on while the map is open
  // drops it immediately, and switching it back off restores the choice.
  const activeView: View = lowBandwidth ? 'list' : view;

  // Search and country are view state, so they live in the URL — written with
  // the History API rather than a Next navigation, as on /my, so the page keeps
  // its prerendered HTML instead of moving behind a client-rendering boundary.
  const [query, setQuery] = useState('');
  // Two controls changed in quick succession would both build on the query
  // from the render before the first write landed, so build every write on the
  // last query we wrote instead.
  const queryRef = useRef('');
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

  const {
    providers,
    isLoading: loading,
    error: providersError,
  } = useProviders({ status: 'Active' });
  const { stats, error: statsError } = useStats();
  const error =
    providersError ||
    statsError ||
    (offline ? 'Cannot reach the API while this browser is offline.' : null);

  // The country list is built from the clinics present, so it can never offer
  // a filter that matches nothing.
  const countries = useMemo(() => clinicCountries(providers), [providers]);
  const searchTerm = searchParams.get('q') ?? '';
  const deferredSearchTerm = useDeferredValue(searchTerm);
  const countryFilter = parseCountry(searchParams.get('country'), countries);
  const filtered = useMemo(
    () => filterClinics(providers, { q: deferredSearchTerm, country: countryFilter }),
    [providers, deferredSearchTerm, countryFilter],
  );
  const visible = useMemo(() => {
    if (favourites.length === 0) return filtered;
    return [...filtered].sort((a, b) => {
      const aFav = favourites.includes(a.address);
      const bFav = favourites.includes(b.address);
      if (aFav === bFav) return 0;
      return aFav ? -1 : 1;
    });
  }, [filtered, favourites]);
  const filtering = searchTerm.trim().length > 0 || countryFilter !== null;

  // Memoized so the map is not torn down and rebuilt on every render: the
  // filter arrays are otherwise new objects each time.
  const { located, unlocated } = useMemo(() => {
    const withLocation: Provider[] = [];
    const withoutLocation: Provider[] = [];
    for (const p of visible) {
      (providerLocation(p) ? withLocation : withoutLocation).push(p);
    }
    return { located: withLocation, unlocated: withoutLocation };
  }, [visible]);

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

  function setParam(key: 'q' | 'country', value: string) {
    writeParams((params) => {
      // Empty values are removed, so an unfiltered directory stays a clean link.
      if (!value) params.delete(key);
      else params.set(key, value);
    });
  }

  function applyPreset(filters: PresetFilters) {
    writeParams((params) => {
      for (const key of ['q', 'country']) {
        if (filters[key]) params.set(key, filters[key]);
        else params.delete(key);
      }
    });
  }

  const { t } = useLocaleContext();
  // Pins live in the URL so they survive visiting a clinic and coming back.
  const pinned = (searchParams.get('compare') ?? '').split(',').filter(Boolean);

  function togglePin(address: string) {
    writeParams((params) => {
      const next = pinned.includes(address)
        ? pinned.filter((a) => a !== address)
        : [...pinned, address];
      if (next.length === 0) params.delete('compare');
      else params.set('compare', next.join(','));
    });
  }

  function clearFilters() {
    writeParams((params) => {
      params.delete('q');
      params.delete('country');
    });
  }

  return (
    <div className="space-y-4">
      <section className="space-y-3.5 rounded-2xl border border-[var(--color-line)] bg-gradient-to-b from-[var(--color-surface)] to-[var(--color-canvas)] p-4 sm:p-5">
        <div className="max-w-2xl space-y-1.5">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 ring-1 ring-emerald-200 ring-inset">
            Care-voucher protocol on Stellar
          </div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--color-ink)] sm:text-2xl">
            Pay for care, not for promises
          </h1>
          <p className="text-xs leading-relaxed text-[var(--color-ink-soft)] sm:text-sm">
            Prepaid, purpose-bound healthcare vouchers that release funds to
            licensed clinics only when independent attesters confirm care was
            delivered.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <a
            href="#directory"
            className="inline-flex max-sm:min-h-11 items-center justify-center gap-2 rounded-lg bg-[var(--color-brand)] px-3.5 py-1.5 text-sm font-medium text-[var(--color-brand-text)] transition hover:opacity-90"
          >
            Browse clinics &darr;
          </a>
          <Link
            href="/how-it-works"
            className="inline-flex max-sm:min-h-11 items-center justify-center gap-2 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3.5 py-1.5 text-sm font-medium text-[var(--color-ink)] transition hover:bg-[var(--color-canvas)]"
          >
            How it works &rarr;
          </Link>
          <Link
            href="/clinic"
            className="inline-flex max-sm:min-h-11 items-center justify-center gap-2 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3.5 py-1.5 text-sm font-medium text-[var(--color-ink)] transition hover:bg-[var(--color-canvas)]"
          >
            Clinic desk
          </Link>
        </div>

        <div className="grid gap-2.5 pt-0.5 sm:grid-cols-3">
          <div className="rounded-xl border border-[var(--color-line)] bg-white/70 p-2.5 sm:p-3">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink)] sm:text-sm">
              <span className="grid h-5 w-5 place-items-center rounded bg-blue-100 text-[11px] font-bold text-blue-800">
                1
              </span>
              <span>
                <GlossaryTerm term="escrow">Escrow (Funders)</GlossaryTerm>
              </span>
            </div>
            <p className="mt-1 text-xs leading-normal text-[var(--color-ink-soft)]">
              Funders commit USDC bound to a named clinic and service. Money is
              held securely in smart contract escrow.
            </p>
          </div>

          <div className="rounded-xl border border-[var(--color-line)] bg-white/70 p-2.5 sm:p-3">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink)] sm:text-sm">
              <span className="grid h-5 w-5 place-items-center rounded bg-amber-100 text-[11px] font-bold text-amber-800">
                2
              </span>
              <span>
                <GlossaryTerm term="attestation">
                  Attestation (Attesters)
                </GlossaryTerm>
              </span>
            </div>
            <p className="mt-1 text-xs leading-normal text-[var(--color-ink-soft)]">
              Clinics claim when seen, and independent third-party attesters
              verify delivery before any payment can settle.
            </p>
          </div>

          <div className="rounded-xl border border-[var(--color-line)] bg-white/70 p-2.5 sm:p-3">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink)] sm:text-sm">
              <span className="grid h-5 w-5 place-items-center rounded bg-emerald-100 text-[11px] font-bold text-emerald-800">
                3
              </span>
              <span>
                <GlossaryTerm term="refund">Refunds (Protection)</GlossaryTerm>
              </span>
            </div>
            <p className="mt-1 text-xs leading-normal text-[var(--color-ink-soft)]">
              If the patient never attends or care is not verified, 100% of the
              funds return to the funder with zero fees.
            </p>
          </div>
        </div>
      </section>

      <WidgetBoundary label="The introduction tour">
        <DemoTour />
      </WidgetBoundary>

      {stats && (
        <WidgetBoundary label="Clinic statistics">
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatTile label="Clinics" value={String(stats.activeProviders)} />
            <StatTile label="Vouchers funded" value={String(stats.vouchers)} />
            <StatTile
              label="Care settled"
              value={String(stats.settledVouchers)}
            />
            <StatTile
              label="Value settled"
              value={`$${formatUsdc(stats.settledValue)}`}
            />
          </section>
        </WidgetBoundary>
      )}

      <WidgetBoundary label="The clinic directory">
      <section id="directory" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Verified clinics</h2>

          <div
            role="group"
            aria-label="Clinic view"
            className="flex items-center gap-0.5 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] p-0.5"
          >
            <ViewToggle
              active={activeView === 'list'}
              onClick={() => setView('list')}
              label="List"
            />
            <ViewToggle
              active={activeView === 'map'}
              onClick={() => setView('map')}
              label="Map"
              disabled={lowBandwidth}
              disabledReason="Map tiles are skipped in low-data mode"
            />
          </div>
          <Link
            href="/clinics/map"
            className="text-sm font-medium text-[var(--color-brand)] underline underline-offset-2"
          >
            Full map
          </Link>
        </div>

        {/* Clinics this browser funded recently, one tap back into their
            checkout (#504). Empty, and so absent, for a first-time funder. */}
        <RecentFundedClinics providers={providers} />

        <div role="search" className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <label className="block">
            <span className="sr-only">Search clinics by name or service</span>
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setParam('q', e.target.value)}
              placeholder="Search clinic name or service"
              className="h-11 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="sr-only">Filter by country</span>
            <select
              value={countryFilter ?? ''}
              onChange={(e) => setParam('country', e.target.value)}
              className="h-11 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 text-sm"
            >
              <option value="">All countries</option>
              {countries.map((country) => (
                <option key={country} value={country}>
                  {country}
                </option>
              ))}
            </select>
          </label>
        </div>

        <FilterPresets
          scope="directory"
          current={Object.fromEntries(searchParams)}
          onApply={applyPreset}
        />

        {lowBandwidth && (
          <p className="text-xs text-[var(--color-ink-soft)]">
            Low-data mode is on: the map and its tiles are skipped. Turn it off
            in the header to see clinic locations.
          </p>
        )}

        {filtering && !loading && !error && providers.length > 0 && (
          <p className="text-xs text-[var(--color-ink-soft)]">
            Showing {visible.length} of {providers.length} clinics
            {countryFilter ? ` in ${countryFilter}` : ''}.
          </p>
        )}

        {error && <Alert>{error}</Alert>}
        {loading && !error && (
          <div className="grid gap-3 sm:grid-cols-2">
            <SkeletonCard />
            <SkeletonCard />
          </div>
        )}

        {!loading && !error && providers.length === 0 && (
          <Empty>
            No verified clinics yet. Register one from the clinic desk, then
            have an administrator activate it.
          </Empty>
        )}

        {!loading && !error && providers.length > 0 && visible.length === 0 && (
          <Empty>
            <p>No clinics match your search.</p>
            <Button variant="ghost" className="mt-3" onClick={clearFilters}>
              Clear search and filters
            </Button>
          </Empty>
        )}

        <ClinicComparison
          providers={providers}
          pinned={pinned}
          onUnpin={togglePin}
        />

        {activeView === 'list' && visible.length > 0 && (
          <div className="density-list grid gap-3 sm:grid-cols-2">
            {visible.map((p) => (
              <div key={p.address} className="flex flex-col gap-1">
                <div className="flex-1">
                  <ClinicCard provider={p} />
                </div>
                <Button
                  variant="ghost"
                  aria-pressed={pinned.includes(p.address)}
                  aria-label={t('clinicCompare.pinName', { name: p.name })}
                  onClick={() => togglePin(p.address)}
                >
                  {t(
                    pinned.includes(p.address)
                      ? 'clinicCompare.pinned'
                      : 'clinicCompare.pin',
                  )}
                </Button>
              </div>
            ))}
          </div>
        )}

        {activeView === 'map' && visible.length > 0 && (
          <div className="space-y-3">
            {located.length > 0 ? (
              <>
                {/* A failing map (or its chunk) must not take the directory
                    down with it; the lists below still render. */}
                <WidgetBoundary label="The map">
                  <DeferredClinicMap providers={located} />
                </WidgetBoundary>
                {/* The same clinics as a list (#501): the map is an image to
                    a screen reader, and clustered markers hide names until
                    zoomed in, so every mapped clinic is one tap away here. */}
                <details className="rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)]">
                  <summary className="min-h-11 cursor-pointer px-4 py-3 text-sm font-medium">
                    List the {located.length} clinic
                    {located.length === 1 ? '' : 's'} on the map
                  </summary>
                  <ul className="divide-y divide-[var(--color-line)] border-t border-[var(--color-line)]">
                    {located.map((p) => (
                      <li key={p.address}>
                        <DetailLink
                          detail={{ kind: 'clinic', id: p.address }}
                          className="flex min-h-11 items-center justify-between gap-3 px-4 py-3 text-sm transition hover:bg-[var(--color-canvas)]"
                        >
                          <span>{p.name}</span>
                          <span className="text-xs text-[var(--color-ink-soft)]">
                            {p.country}
                          </span>
                        </DetailLink>
                      </li>
                    ))}
                  </ul>
                </details>
              </>
            ) : (
              <Empty>No clinic has published a location yet.</Empty>
            )}

            {unlocated.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-medium">
                  Clinics without a published location
                </h3>
                <ul className="divide-y divide-[var(--color-line)] rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)]">
                  {unlocated.map((p) => (
                    <li key={p.address}>
                      <DetailLink
                        detail={{ kind: 'clinic', id: p.address }}
                        className="density-row flex min-h-11 items-center justify-between gap-3 px-4 py-3 text-sm transition hover:bg-[var(--color-canvas)]"
                      >
                        <span>{p.name}</span>
                        <span className="text-xs text-[var(--color-ink-soft)]">
                          {p.country}
                        </span>
                      </DetailLink>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>
      </WidgetBoundary>
    </div>
  );
}

function ViewToggle({
  active,
  onClick,
  label,
  disabled = false,
  disabledReason,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  disabled?: boolean;
  disabledReason?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
      title={disabled ? disabledReason : undefined}
      className={`rounded-md px-3 py-1 text-sm font-medium transition max-sm:min-h-11 max-sm:px-4 ${
        active
          ? 'bg-[var(--color-brand)] text-[var(--color-brand-text)]'
          : 'text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]'
      } disabled:cursor-not-allowed disabled:opacity-40`}
    >
      {label}
    </button>
  );
}

function ClinicCard({ provider: p }: { provider: Provider }) {
  return (
    <DetailLink detail={{ kind: 'clinic', id: p.address }}>
      <Card className="density-row h-full p-4 transition hover:border-[var(--color-brand)] sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="break-words font-medium">{p.name}</h3>
            <p className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
              {p.country}
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
            Verified
          </span>
        </div>

        <ul className="mt-4 space-y-1.5">
          {p.services.slice(0, 3).map((s) => (
            <li key={s.code} className="flex justify-between gap-3 text-sm">
              <span className="min-w-0 break-words text-[var(--color-ink-soft)]">
                {s.label}
              </span>
              <span className="flex shrink-0 flex-col items-end">
                <span className="mono">${formatUsdc(s.price)}</span>
                <LocalEstimate amount={s.price} />
              </span>
            </li>
          ))}
          {p.services.length === 0 && (
            <li className="text-sm text-[var(--color-ink-soft)]">
              No services listed yet
            </li>
          )}
        </ul>
      </Card>
    </DetailLink>
  );
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <Card className="p-4">
      <div className="text-xs tracking-wide text-[var(--color-ink-soft)] uppercase">
        {label}
      </div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
    </Card>
  );
}
