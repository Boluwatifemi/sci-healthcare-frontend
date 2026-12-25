'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import Link from 'next/link';

import { toBaseUnits } from '@/lib/amounts';
import { saveScannedPresenceCode } from '@/lib/presence-proof';
import { registry } from '@/lib/protocol';
import { Button, Empty } from '@/components/ui';
import { ClinicChecklist } from '@/components/ClinicChecklist';
import { OfflineClaimQueue } from '@/components/OfflineClaimQueue';
import { RecentVouchers } from '@/components/RecentVouchers';
import { Sep24Cashout } from '@/components/Sep24Cashout';
import { WidgetBoundary } from '@/components/WidgetBoundary';
import {
  ClinicAnalyticsSection,
  ClinicCapacitySection,
  ClinicDailySummarySection,
  ClinicDocumentsSection,
  ClinicEarningsSection,
  ClinicPriceScheduleSection,
  ClinicRegistrationSection,
  ClinicServiceManagerSection,
  ClinicVoucherQueueSection,
  STANDING_TEXT,
  useClinicDesk,
} from '@/components/clinic-desk';

// The camera decoder is large, so it loads when the scanner is opened.
const QrScannerModal = dynamic(
  () =>
    import('@/components/QrScannerModal').then(
      (module) => module.QrScannerModal,
    ),
  { ssr: false },
);

type ClinicTab = 'desk' | 'analytics' | 'documents';

const CLINIC_TABS: Array<{ id: ClinicTab; labelKey: string }> = [
  { id: 'desk', labelKey: 'clinic.tabs.desk' },
  { id: 'analytics', labelKey: 'clinic.tabs.analytics' },
  { id: 'documents', labelKey: 'clinic.tabs.documents' },
];

export default function ClinicDeskPage() {
  const d = useClinicDesk();
  const [tab, setTab] = useState<ClinicTab>('desk');

  if (!d.address) {
    return <Empty>{d.t('clinic.connectWallet')}</Empty>;
  }

  return (
    <div className="clinic-desk-page space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{d.t('clinic.title')}</h1>
          <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
            {d.standing === null ? d.t('clinic.checking') : STANDING_TEXT[d.standing]}
          </p>
          {d.standing !== null &&
            d.standing !== 'Unregistered' &&
            d.capacity !== undefined && (
              <p
                className={`mt-1 text-sm font-medium ${
                  d.full
                    ? 'text-[var(--color-danger)]'
                    : 'text-[var(--color-brand)]'
                }`}
              >
                {d.full
                  ? d.t('clinic.capacityFull')
                  : d.capacity === 0
                    ? d.t('clinic.capacityUnlimitedShort', {
                        open: d.outstanding ?? 0,
                      })
                    : d.t('clinic.capacityOutstanding', {
                        open: d.outstanding ?? 0,
                        max: d.capacity,
                      })}
              </p>
            )}
        </div>
        <div>
          <Button
            variant="ghost"
            onClick={() => d.setScannerOpen(true)}
            className="flex items-center gap-1.5"
            aria-label="Scan voucher QR code"
          >
            <svg
              aria-hidden="true"
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="3" width="7" height="7" />
              <rect x="14" y="3" width="7" height="7" />
              <rect x="14" y="14" width="7" height="7" />
              <rect x="3" y="14" width="7" height="7" />
            </svg>
            <span>{d.t('clinic.scanVoucherQr')}</span>
          </Button>
        </div>
      </div>

      {d.scannerOpen && (
        <WidgetBoundary label="The scanner">
          <QrScannerModal
            open={d.scannerOpen}
            onClose={() => d.setScannerOpen(false)}
            onScan={(voucherId, presenceSecret) => {
              d.setScannerOpen(false);
              // The code stays in memory; it is never put in a URL or stored.
              if (presenceSecret) {
                saveScannedPresenceCode(voucherId, presenceSecret);
              }
              d.router.push(`/vouchers/${voucherId}`);
            }}
          />
        </WidgetBoundary>
      )}

      <div role="group" aria-label={d.t('clinic.tabs.label')} className="flex flex-wrap gap-2">
        {CLINIC_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`inline-flex max-sm:min-h-11 items-center rounded-full border px-4 py-1.5 text-sm font-medium transition ${
              tab === item.id
                ? 'border-transparent bg-[var(--color-brand)] text-[var(--color-brand-text)]'
                : 'border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-ink-soft)] hover:bg-[var(--color-canvas)] hover:text-[var(--color-ink)]'
            }`}
          >
            {d.t(item.labelKey)}
          </button>
        ))}
      </div>

      {tab === 'analytics' && (
        <ClinicAnalyticsSection
          vouchers={d.earningsVouchers}
          receipts={d.earningsReceipts}
          now={d.now}
          t={d.t}
        />
      )}

      {tab === 'documents' && (
        <ClinicDocumentsSection clinicAddress={d.address} t={d.t} />
      )}

      {tab === 'desk' && (
        <>
      {d.standing !== null && (d.standing === 'Unregistered' || d.provider !== null) && (
        <ClinicChecklist
          status={d.standing}
          services={d.provider?.services ?? []}
          vouchers={d.earningsVouchers}
        />
      )}
      <RecentVouchers />
      <OfflineClaimQueue />

      {d.standing !== null && d.standing !== 'Unregistered' && (
        <ClinicDailySummarySection
          dailyEarnings={d.dailyEarnings}
          earningsLoading={d.loadingEarnings}
          receiptsLoading={d.receiptsLoading}
          earningsError={d.earningsError}
          receiptsError={d.receiptsError}
          now={d.now}
          timeZone={d.timeZone}
          locale={d.locale}
          t={d.t}
        />
      )}

      {d.standing !== null && d.standing !== 'Unregistered' && (
        <div className="space-y-3">
          <ClinicEarningsSection
            clinicStats={d.stats}
            earnings={d.earnings}
            earningsReady={!d.loadingEarnings && d.earnings !== null}
            earningsLoading={d.loadingEarnings}
            statsError={d.statsError}
            earningsError={d.earningsError}
            months={d.months}
            locale={d.locale}
            t={d.t}
          />
          <Link href="/clinic/earnings" className="inline-block text-sm underline">
            {d.t('earningsPage.viewHistory')}
          </Link>
        </div>
      )}

      {d.standing === 'Unregistered' && (
        <ClinicRegistrationSection
          name={d.name}
          setName={d.setName}
          country={d.country}
          setCountry={d.setCountry}
          submitting={d.busy}
          registerClinic={() =>
            void d.submit(() =>
              registry.registerProvider(d.address!, d.name, d.country, d.signTransaction!),
            )
          }
          t={d.t}
        />
      )}

      {d.standing === 'Active' && (
        <ClinicServiceManagerSection
          services={d.provider?.services ?? []}
          editingCode={d.editingCode}
          code={d.code}
          setCode={d.setCode}
          label={d.label}
          setLabel={d.setLabel}
          price={d.price}
          setPrice={d.setPrice}
          submitting={d.busy}
          saveService={() =>
            void d.submit(async () => {
              const res = await registry.upsertService(
                d.address!,
                Number(d.code),
                d.label,
                toBaseUnits(d.price),
                d.signTransaction!,
              );
              d.resetServiceForm();
              return res;
            })
          }
          removeService={(serviceCode) =>
            void d.submit(() =>
              registry.removeService(d.address!, serviceCode, d.signTransaction!),
            )
          }
          edit={d.edit}
          resetServiceForm={d.resetServiceForm}
          locale={d.locale}
          t={d.t}
        />
      )}

      {d.standing === 'Active' && (
        <ClinicCapacitySection
          capacity={d.capacity}
          submitting={d.busy}
          onSave={(maxOutstanding) =>
            void d.submit(() =>
              registry.setCapacity(
                d.address!,
                maxOutstanding,
                d.signTransaction!,
              ),
            )
          }
          t={d.t}
        />
      )}

      {d.standing === 'Active' && (
        <ClinicPriceScheduleSection
          services={(d.provider?.services ?? []).filter(
            (service) => service.active !== false,
          )}
          now={d.now}
          submitting={d.busy}
          onSchedule={(code, price, effectiveAt) =>
            void d.submit(() =>
              registry.scheduleServicePrice(
                d.address!,
                code,
                price,
                effectiveAt,
                d.signTransaction!,
              ),
            )
          }
          t={d.t}
        />
      )}

      {d.standing === 'Active' && d.provider?.country && (
        <Sep24Cashout
          account={d.address}
          country={d.provider.country}
          signTransaction={d.signTransaction!}
        />
      )}

      <ClinicVoucherQueueSection
        vouchers={d.vouchers}
        visibleVouchers={d.visibleVouchers}
        settleable={d.settleable}
        settleAllBusy={d.settleAllBusy}
        settleProgress={d.settleProgress}
        settleSummary={d.settleSummary}
        statusFilter={d.statusFilter}
        setStatusFilter={d.setStatusFilter}
        statusTabs={d.statusTabs}
        counts={d.counts}
        search={d.search}
        setSearch={d.setSearch}
        filtering={d.filtering}
        advancedFilters={d.advancedFilters}
        clearFilters={d.clearFilters}
        onSettleAll={() => void d.settleAll()}
        onDone={d.refreshAll}
        t={d.t}
      />
        </>
      )}
    </div>
  );
}
