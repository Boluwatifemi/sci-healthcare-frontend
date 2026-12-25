'use client';

import Link from 'next/link';
import { useMemo } from 'react';

import { ClinicEarningsSection } from '@/components/clinic-desk';
import { Skeleton } from '@/components/Skeleton';
import { Empty } from '@/components/ui';
import { useLocaleContext } from '@/i18n/LocaleContext';
import { formatDate, formatUsdc } from '@/lib/amounts';
import { monthlyEarnings, payoutHistory, summariseEarnings } from '@/lib/clinic-earnings';
import {
  useProvider,
  useProviderReceipts,
  useProviderStats,
  useProviderVouchers,
} from '@/lib/hooks/useData';
import { useWallet } from '@/lib/wallet';

/**
 * Provider earnings (#558): the same totals and monthly table as the clinic
 * desk, plus one row per settled payout. Only a registered clinic has anything
 * to read, so the provider record gates the data hooks.
 */
export default function ClinicEarningsPage() {
  const { address, connect } = useWallet();
  const { t, locale } = useLocaleContext();

  const { provider } = useProvider(address);
  const registered = provider ? address : null;

  const { stats, error: statsError } = useProviderStats(registered);
  const {
    vouchers,
    error: vouchersError,
    isLoading: vouchersLoading,
  } = useProviderVouchers(registered);
  const {
    receipts,
    error: receiptsError,
    isLoading: receiptsLoading,
  } = useProviderReceipts(registered);

  const earnings = useMemo(() => summariseEarnings(vouchers), [vouchers]);
  const months = useMemo(() => monthlyEarnings(vouchers), [vouchers]);
  const payouts = useMemo(() => payoutHistory(receipts, vouchers), [receipts, vouchers]);
  const earningsReady = !vouchersLoading && !vouchersError;

  return (
    <div className="space-y-8">
      <Link href="/clinic" className="text-sm underline">
        {t('earningsPage.backToDesk')}
      </Link>
      <h1 className="text-2xl font-bold">{t('earningsPage.title')}</h1>

      {!address ? (
        <Empty
          title={t('clinic.connectWallet')}
          action={
            <button type="button" onClick={() => void connect()} className="underline">
              {t('components.connectButton.connect')}
            </button>
          }
        />
      ) : !registered ? (
        <Empty
          title={t('earningsPage.notRegistered')}
          action={
            <Link href="/clinic" className="underline">
              {t('earningsPage.backToDesk')}
            </Link>
          }
        />
      ) : (
        <>
          <ClinicEarningsSection
            clinicStats={stats}
            earnings={earnings}
            earningsReady={earningsReady}
            earningsLoading={vouchersLoading}
            statsError={statsError}
            earningsError={vouchersError}
            months={months}
            locale={locale}
            t={t}
          />

          <section aria-labelledby="payout-history" className="space-y-3">
            <h2 id="payout-history" className="text-lg font-semibold">
              {t('earningsPage.payoutHistory')}
            </h2>
            {receiptsError ? (
              <p className="text-sm text-[var(--color-ink-soft)]">
                {t('earningsPage.payoutsUnavailable')}
              </p>
            ) : receiptsLoading ? (
              <Skeleton className="h-24 w-full" />
            ) : payouts.length === 0 ? (
              <Empty title={t('earningsPage.noPayouts')} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
                      <th scope="col" className="py-2 pr-4">{t('earningsPage.date')}</th>
                      <th scope="col" className="py-2 pr-4">{t('earningsPage.service')}</th>
                      <th scope="col" className="py-2 pr-4 text-right">{t('earningsPage.gross')}</th>
                      <th scope="col" className="py-2 pr-4 text-right">{t('earningsPage.fee')}</th>
                      <th scope="col" className="py-2 pr-4 text-right">{t('earningsPage.net')}</th>
                      <th scope="col" className="py-2">{t('earningsPage.voucher')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payouts.map((row) => (
                      <tr key={row.voucherId} className="border-t border-[var(--color-line)]">
                        <td className="py-2 pr-4">{formatDate(row.settledAt)}</td>
                        <td className="py-2 pr-4">{row.serviceLabel ?? '—'}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">${formatUsdc(row.gross, locale)}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">${formatUsdc(row.fee, locale)}</td>
                        <td className="py-2 pr-4 text-right font-medium tabular-nums">${formatUsdc(row.net, locale)}</td>
                        <td className="py-2">
                          <Link href={`/vouchers/${row.voucherId}`} className="underline">
                            #{row.voucherId}
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
