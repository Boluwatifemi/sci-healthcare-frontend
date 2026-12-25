'use client';

import Link from 'next/link';

import { DetailLink } from '@/components/DetailLink';
import { SkeletonRow } from '@/components/Skeleton';
import { Alert, Button, Card, Empty } from '@/components/ui';
import { inboxMessages } from '@/i18n/inbox-messages';
import { useFeatureLocale } from '@/i18n/LocaleContext';
import { timeUntil } from '@/lib/amounts';
import {
  INBOX_ROLES,
  ROLE_PAGES,
  type InboxItem,
  type InboxRole,
} from '@/lib/inbox';
import { useInbox, useLiveUpdates, useNow } from '@/lib/hooks';
import { useWallet } from '@/lib/wallet';

/**
 * Needs-attention inbox (#495).
 *
 * One list of what is waiting on the connected wallet, grouped by the role it
 * acts in. Each item names the action, the voucher and its deadline, and
 * links to the voucher, where the action itself is offered. The role pages
 * stay where the work is done; this page is where it is found.
 */
export default function InboxPage() {
  const { address, connect } = useWallet();
  const { t } = useFeatureLocale(inboxMessages);
  useLiveUpdates();
  const { inbox, count, isLoading, error, isAttester } = useInbox(address);

  if (!address) {
    return (
      <Empty
        title={t('inbox.connectTitle')}
        description={t('inbox.connectBody')}
        action={
          <Button onClick={() => void connect()}>{t('inbox.connect')}</Button>
        }
      />
    );
  }

  // A role with nothing pending is still listed when it is one the wallet
  // holds, so "nothing to do" is an answer rather than an absence. The
  // attester section appears only for allowlisted wallets.
  const roles = INBOX_ROLES.filter((role) => role !== 'attester' || isAttester);

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">
          {t('inbox.title')}
        </h1>
        <p className="text-sm text-[var(--color-ink-soft)]">
          {t('inbox.intro')}
        </p>
        {!isLoading && (
          <p role="status" className="text-sm font-medium">
            {count === 0 ? t('inbox.allClear') : t('inbox.count', { count })}
          </p>
        )}
      </header>

      {error && <Alert>{error}</Alert>}

      {roles.map((role) => (
        <RoleSection
          key={role}
          role={role}
          items={inbox[role]}
          loading={isLoading}
        />
      ))}
    </div>
  );
}

function RoleSection({
  role,
  items,
  loading,
}: {
  role: InboxRole;
  items: InboxItem[];
  loading: boolean;
}) {
  const { t } = useFeatureLocale(inboxMessages);
  const headingId = `inbox-${role}`;

  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={headingId} className="text-base font-semibold">
          {t(`inbox.roles.${role}`)}{' '}
          <span className="text-sm font-normal text-[var(--color-ink-soft)]">
            ({items.length})
          </span>
        </h2>
        <Link
          href={ROLE_PAGES[role]}
          className="text-sm font-medium text-[var(--color-brand)] underline underline-offset-2 hover:opacity-80"
        >
          {t(`inbox.rolePages.${role}`)}
        </Link>
      </div>

      {loading && items.length === 0 ? (
        <Card className="divide-y divide-[var(--color-line)]">
          <SkeletonRow />
          <SkeletonRow />
        </Card>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--color-line)] px-4 py-3 text-sm text-[var(--color-ink-soft)]">
          {t(`inbox.empty.${role}`)}
        </p>
      ) : (
        <Card>
          <ul className="divide-y divide-[var(--color-line)]">
            {items.map((item) => (
              <li key={item.key}>
                <InboxRow item={item} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}

function InboxRow({ item }: { item: InboxItem }) {
  const { t, locale } = useFeatureLocale(inboxMessages);
  const now = useNow();
  const service =
    item.serviceLabel ?? t('inbox.serviceCode', { code: item.serviceCode });

  return (
    <DetailLink
      detail={{ kind: 'voucher', id: item.voucherId }}
      className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm transition hover:bg-[var(--color-canvas)]"
    >
      <span className="min-w-0">
        <span className="block font-medium text-[var(--color-ink)]">
          {t(`inbox.kinds.${item.kind}`)}
        </span>
        <span className="block text-xs text-[var(--color-ink-soft)]">
          {t('inbox.summary', {
            id: item.voucherId,
            service,
            clinic: item.clinicName,
            amount: item.amountDisplay,
          })}
        </span>
      </span>
      {item.dueAt !== null && (
        <span className="shrink-0 text-xs text-[var(--color-ink-soft)]">
          {t(`inbox.due.${item.kind}`, {
            time: timeUntil(new Date(item.dueAt), now, locale),
          })}
        </span>
      )}
    </DetailLink>
  );
}
