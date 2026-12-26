'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { formatUsdc } from '@/lib/amounts';
import {
  GROUP_LIMIT,
  OPEN_SEARCH_EVENT,
  SEARCH_GROUPS,
  matchesSearch,
  ownVouchers,
  searchClinics,
  searchServices,
  searchVouchers,
  voucherNumber,
  type SearchGroup,
} from '@/lib/global-search';
import {
  useAdminAccess,
  useProviders,
  useServices,
  useVouchers,
} from '@/lib/hooks';
import { useWallet } from '@/lib/wallet';
import { useLocaleContext } from '@/i18n/LocaleContext';
import { Modal } from '@/components/ui';

type Command = {
  id: string;
  label: string;
  description: string;
  href: string;
};

type Group = {
  id: SearchGroup;
  results: Command[];
  /** Matches beyond the ones listed. */
  more: number;
};

/** The API returns at most this many vouchers per list. */
const VOUCHER_LIMIT = 100;

type PageCommand = {
  id: string;
  labelKey: string;
  descriptionKey: string;
  href: string;
};

const PAGES: PageCommand[] = [
  {
    id: 'clinics',
    labelKey: 'nav.clinics',
    descriptionKey: 'components.commandPalette.pages.clinics',
    href: '/',
  },
  {
    id: 'services',
    labelKey: 'components.commandPalette.groups.services',
    descriptionKey: 'components.commandPalette.pages.services',
    href: '/services',
  },
  {
    id: 'how-it-works',
    labelKey: 'nav.howItWorks',
    descriptionKey: 'components.commandPalette.pages.howItWorks',
    href: '/how-it-works',
  },
  {
    id: 'my-vouchers',
    labelKey: 'nav.myVouchers',
    descriptionKey: 'components.commandPalette.pages.myVouchers',
    href: '/my',
  },
  {
    id: 'recurring',
    labelKey: 'nav.recurring',
    descriptionKey: 'components.commandPalette.pages.recurring',
    href: '/recurring',
  },
  {
    id: 'clinic-desk',
    labelKey: 'nav.clinicDesk',
    descriptionKey: 'components.commandPalette.pages.clinicDesk',
    href: '/clinic',
  },
  {
    id: 'attest',
    labelKey: 'nav.attest',
    descriptionKey: 'components.commandPalette.pages.attest',
    href: '/attest',
  },
  {
    id: 'attesters',
    labelKey: 'nav.attesters',
    descriptionKey: 'components.commandPalette.pages.attesters',
    href: '/attesters',
  },
  {
    id: 'stats',
    labelKey: 'nav.stats',
    descriptionKey: 'components.commandPalette.pages.stats',
    href: '/stats',
  },
  {
    id: 'faq',
    labelKey: 'nav.faq',
    descriptionKey: 'components.commandPalette.pages.faq',
    href: '/faq',
  },
  {
    id: 'help',
    labelKey: 'nav.help',
    descriptionKey: 'components.commandPalette.pages.help',
    href: '/help',
  },
  {
    id: 'inbox',
    labelKey: 'nav.inbox',
    descriptionKey: 'components.commandPalette.pages.inbox',
    href: '/inbox',
  },
  {
    id: 'import',
    labelKey: 'nav.import',
    descriptionKey: 'components.commandPalette.pages.import',
    href: '/my/import',
  },
  {
    id: 'privacy',
    labelKey: 'nav.privacy',
    descriptionKey: 'components.commandPalette.pages.privacy',
    href: '/privacy',
  },
  {
    id: 'settings',
    labelKey: 'settings.title',
    descriptionKey: 'settings.links.description',
    href: '/settings',
  },
];

const ADMIN_PAGE: PageCommand = {
  id: 'admin',
  labelKey: 'components.commandPalette.pages.adminLabel',
  descriptionKey: 'components.commandPalette.pages.admin',
  href: '/admin',
};

/**
 * The global search (#513), opened from the header or with Ctrl/Cmd+K.
 *
 * One box over clinics, services, the connected wallet's vouchers and the
 * app's pages, grouped by kind. Lists come from the API and are matched in
 * the browser (see `@/lib/global-search`). Focus stays in the box, and the
 * arrow keys move through all groups as one list.
 */
export function CommandPalette() {
  const router = useRouter();
  const { address } = useWallet();
  const { isAdmin } = useAdminAccess(address);
  const { t } = useLocaleContext();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const term = query.trim();

  // The palette is mounted in the root layout, so fetching here on mount
  // would make every page in the app read these lists. They are only ever
  // shown while it is open.
  const clinics = useProviders(open ? { status: 'Active' } : null);
  const services = useServices(undefined, open);
  const owner = open && address ? address : null;
  const funded = useVouchers(
    owner ? { funder: owner, limit: VOUCHER_LIMIT } : null,
  );
  const received = useVouchers(
    owner ? { provider: owner, limit: VOUCHER_LIMIT } : null,
  );

  const groups = useMemo(() => {
    const found: Record<SearchGroup, Command[]> = {
      vouchers: [],
      clinics: [],
      services: [],
      pages: (isAdmin ? [...PAGES, ADMIN_PAGE] : PAGES)
        .map(({ labelKey, descriptionKey, ...command }) => ({
          ...command,
          label: t(labelKey),
          description: t(descriptionKey),
        }))
        .filter((page) =>
          matchesSearch(`${page.label} ${page.description}`, term),
        ),
    };

    if (term) {
      found.vouchers = searchVouchers(
        ownVouchers(funded.vouchers, received.vouchers),
        term,
      ).map((voucher) => ({
        id: `voucher-${voucher.id}`,
        label: t('components.commandPalette.openVoucher', { id: voucher.id }),
        description: [
          voucher.serviceLabel,
          voucher.provider.name,
          voucher.status,
        ]
          .filter(Boolean)
          .join(' · '),
        href: `/vouchers/${encodeURIComponent(voucher.id)}`,
      }));
      // Any voucher can be opened by its number, not only the wallet's own.
      const number = voucherNumber(term);
      if (number && found.vouchers[0]?.id !== `voucher-${number}`) {
        found.vouchers.unshift({
          id: `voucher-${number}`,
          label: t('components.commandPalette.openVoucher', { id: number }),
          description: t('components.commandPalette.openVoucherDescription'),
          href: `/vouchers/${encodeURIComponent(number)}`,
        });
      }
      found.clinics = searchClinics(clinics.providers, term).map(
        (provider) => ({
          id: `clinic-${provider.address}`,
          label: provider.name,
          description: t('components.commandPalette.clinicCountry', {
            country: provider.country,
          }),
          href: `/clinics/${provider.address}`,
        }),
      );
      found.services = searchServices(services.services, term).map(
        (service) => ({
          id: `service-${service.code}`,
          label: service.labels[0] ?? String(service.code),
          description: t('components.commandPalette.serviceSummary', {
            count: service.clinicCount,
            price: `$${formatUsdc(service.minPrice)}`,
          }),
          href: `/services/${service.code}`,
        }),
      );
    }

    return SEARCH_GROUPS.map((id): Group => {
      // Pages are a short fixed list, and the menu shown before typing.
      const limit = id === 'pages' ? Infinity : GROUP_LIMIT;
      return {
        id,
        results: found[id].slice(0, limit),
        more: Math.max(0, found[id].length - limit),
      };
    }).filter((group) => group.results.length > 0);
  }, [
    clinics.providers,
    funded.vouchers,
    isAdmin,
    received.vouchers,
    services.services,
    t,
    term,
  ]);
  const results = useMemo(
    () => groups.flatMap((group) => group.results),
    [groups],
  );
  // The lists arrive while someone is typing; stay inside what is shown.
  const active = Math.min(activeIndex, Math.max(0, results.length - 1));

  const loading =
    clinics.isLoading ||
    services.isLoading ||
    funded.isLoading ||
    received.isLoading;
  const failed = Boolean(
    clinics.error || services.error || funded.error || received.error,
  );
  const voucherTotal = Math.max(funded.total, received.total);
  const notes = term
    ? [
        loading && t('components.commandPalette.loading'),
        failed && t('components.commandPalette.sourceFailed'),
        !address && t('components.commandPalette.connectHint'),
        voucherTotal > VOUCHER_LIMIT &&
          t('components.commandPalette.partialVouchers'),
      ].filter((note): note is string => Boolean(note))
    : [];

  const openSearch = useCallback(() => {
    setQuery('');
    setActiveIndex(0);
    setOpen(true);
  }, []);

  useEffect(() => {
    window.addEventListener(OPEN_SEARCH_EVENT, openSearch);
    return () => window.removeEventListener(OPEN_SEARCH_EVENT, openSearch);
  }, [openSearch]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((current) => {
          if (!current) {
            setQuery('');
            setActiveIndex(0);
          }
          return !current;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  // Focus never leaves the box, so the browser does not scroll to the option.
  useEffect(() => {
    if (!open) return;
    document
      .getElementById(`command-option-${active}`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [active, open]);

  const close = useCallback(() => {
    setOpen(false);
  }, []);

  function navigate(command: Command) {
    close();
    router.push(command.href);
  }

  function onInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex(results.length ? (active + 1) % results.length : 0);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex(
        results.length ? (active - 1 + results.length) % results.length : 0,
      );
    } else if (event.key === 'Enter' && results[active]) {
      event.preventDefault();
      navigate(results[active]);
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title={t('components.commandPalette.title')}
    >
      <label htmlFor="command-search" className="sr-only">
        {t('components.commandPalette.search')}
      </label>
      <input
        ref={inputRef}
        id="command-search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded="true"
        aria-controls="command-results"
        aria-activedescendant={
          results[active] ? `command-option-${active}` : undefined
        }
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActiveIndex(0);
        }}
        onKeyDown={onInputKeyDown}
        placeholder={t('components.commandPalette.search')}
        className="h-12 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 text-base text-[var(--color-ink)] outline-none focus:border-[var(--color-brand)] focus:ring-2 focus:ring-[var(--color-brand)]/20"
      />
      <div
        id="command-results"
        role="listbox"
        aria-label={t('components.commandPalette.results')}
        className="mt-2 max-h-[min(55vh,24rem)] overflow-y-auto"
      >
        {groups.map((group) => (
          <div
            key={group.id}
            role="group"
            aria-labelledby={`command-group-${group.id}`}
          >
            <p
              id={`command-group-${group.id}`}
              className="px-3 pt-3 pb-1 text-xs font-semibold tracking-wide text-[var(--color-ink-soft)] uppercase"
            >
              {t(`components.commandPalette.groups.${group.id}`)}
            </p>
            {group.results.map((command) => {
              const index = results.indexOf(command);
              return (
                <button
                  key={command.id}
                  type="button"
                  id={`command-option-${index}`}
                  role="option"
                  aria-selected={index === active}
                  tabIndex={index === active ? 0 : -1}
                  onFocus={() => setActiveIndex(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseMove={() => setActiveIndex(index)}
                  onClick={() => navigate(command)}
                  className={`flex min-h-12 w-full cursor-pointer flex-col justify-center rounded-md border-0 border-s-4 px-3 py-2 text-start ${
                    index === active
                      ? 'border-[var(--color-brand)] bg-[var(--color-canvas)] text-[var(--color-ink)]'
                      : 'border-transparent bg-transparent text-[var(--color-ink-soft)]'
                  }`}
                >
                  <span className="font-medium text-[var(--color-ink)]">
                    {command.label}
                  </span>
                  <span className="text-xs">{command.description}</span>
                </button>
              );
            })}
            {group.more > 0 && (
              <p className="px-3 py-1 text-xs text-[var(--color-ink-soft)]">
                {t('components.commandPalette.more', { count: group.more })}
              </p>
            )}
          </div>
        ))}
      </div>
      {results.length === 0 && !loading && (
        <p
          aria-live="polite"
          className="px-3 py-4 text-sm text-[var(--color-ink-soft)]"
        >
          {t('components.commandPalette.noResults')}
        </p>
      )}
      {notes.map((note) => (
        <p
          key={note}
          className="px-3 pt-2 text-xs text-[var(--color-ink-soft)]"
        >
          {note}
        </p>
      ))}
      <p className="sr-only" aria-live="polite">
        {t('components.commandPalette.resultCount', { count: results.length })}
      </p>
    </Modal>
  );
}
