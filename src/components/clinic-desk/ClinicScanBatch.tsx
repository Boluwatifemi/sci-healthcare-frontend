'use client';

import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';

import { VoucherRow } from '@/components/VoucherRow';
import { WidgetBoundary } from '@/components/WidgetBoundary';
import { Alert, Button, Card } from '@/components/ui';
import { useLocaleContext } from '@/i18n/LocaleContext';
import { useVoucher } from '@/lib/hooks';
import {
  getScannedPresenceCode,
  saveScannedPresenceCode,
} from '@/lib/presence-proof';
import { scanBatch, useScanBatch } from '@/lib/scan-batch';
import { useWallet } from '@/lib/wallet';

// The camera decoder is large, so it loads when the scanner is opened.
const QrScannerModal = dynamic(
  () =>
    import('@/components/QrScannerModal').then(
      (module) => module.QrScannerModal,
    ),
  { ssr: false },
);

/** The review list's heading, focused when the clerk finishes a batch. */
export const SCAN_BATCH_HEADING_ID = 'clinic-scan-batch-heading';

/** Keep a code read off a pass (scanned or typed) for the claim screen. */
function rememberPresenceCode(voucherId: string, presenceSecret?: string) {
  if (presenceSecret) saveScannedPresenceCode(voucherId, presenceSecret);
}

/**
 * The clinic desk's "Scan voucher QR" button and its scanner.
 *
 * A single scan, or a voucher number typed in instead (#490), opens the
 * voucher. In batch mode (#491) every scan is queued for the review list
 * below, and the camera stays open for the next patient.
 */
export function ClinicScanControl() {
  const router = useRouter();
  const { t } = useLocaleContext();
  const [open, setOpen] = useState(false);
  const ids = useScanBatch();

  // Stable callbacks: the modal re-renders on every queued scan, and a new
  // `onClose` would make it re-run its focus handling each time.
  const close = useCallback(() => setOpen(false), []);
  const onScan = useCallback(
    (voucherId: string, presenceSecret?: string) => {
      rememberPresenceCode(voucherId, presenceSecret);
      setOpen(false);
      router.push(`/vouchers/${voucherId}`);
    },
    [router],
  );
  const batch = useMemo(
    () => ({
      ids,
      onAdd: (voucherId: string, presenceSecret?: string) => {
        rememberPresenceCode(voucherId, presenceSecret);
        return scanBatch.add(voucherId);
      },
      onRemove: scanBatch.remove,
      onReview: () => {
        setOpen(false);
        // After the dialog has handed focus back, move it to the list.
        requestAnimationFrame(() => {
          const heading = document.getElementById(SCAN_BATCH_HEADING_ID);
          heading?.scrollIntoView({ block: 'start' });
          heading?.focus();
        });
      },
    }),
    [ids],
  );

  return (
    <>
      <Button
        variant="ghost"
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5"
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
        <span>{t('clinic.scanVoucherQr')}</span>
        {ids.length > 0 && (
          <span className="rounded-full bg-[var(--color-canvas)] px-1.5 py-0.5 text-[11px] tabular-nums">
            {t('scanDesk.review.queuedBadge', { count: ids.length })}
          </span>
        )}
      </Button>

      {open && (
        <WidgetBoundary label="The scanner">
          <QrScannerModal
            open={open}
            onClose={close}
            onScan={onScan}
            batch={batch}
          />
        </WidgetBoundary>
      )}
    </>
  );
}

/**
 * Vouchers scanned in batch mode, each with the same actions as the incoming
 * list. Hidden while the batch is empty.
 */
export function ScannedBatchReview({
  disabled = false,
}: {
  disabled?: boolean;
}) {
  const { t } = useLocaleContext();
  const ids = useScanBatch();
  if (ids.length === 0) return null;

  return (
    <section aria-labelledby={SCAN_BATCH_HEADING_ID} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id={SCAN_BATCH_HEADING_ID}
          tabIndex={-1}
          className="text-lg font-semibold outline-none"
        >
          {t('scanDesk.review.title', { count: ids.length })}
        </h2>
        <Button
          variant="ghost"
          className="px-3 py-1.5 text-xs"
          onClick={scanBatch.clear}
        >
          {t('scanDesk.review.clear')}
        </Button>
      </div>
      <p className="text-xs text-[var(--color-ink-soft)]">
        {t('scanDesk.review.hint')}
      </p>
      <div className="space-y-3">
        {ids.map((id) => (
          <ScannedVoucherItem key={id} id={id} disabled={disabled} />
        ))}
      </div>
    </section>
  );
}

function ScannedVoucherItem({
  id,
  disabled,
}: {
  id: string;
  disabled: boolean;
}) {
  const { t } = useLocaleContext();
  const { address } = useWallet();
  const { voucher, error, isLoading } = useVoucher(id);
  // Only rendered on the client: the batch is empty on the server snapshot.
  const hasPresenceCode = getScannedPresenceCode(id) !== null;
  const otherClinic =
    voucher !== null &&
    address !== null &&
    voucher.provider.address !== address;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-2">
          <span className="mono font-medium">#{id}</span>
          {hasPresenceCode && (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">
              {t('scanDesk.review.presenceCaptured')}
            </span>
          )}
        </span>
        <button
          type="button"
          onClick={() => scanBatch.remove(id)}
          aria-label={t('scanDesk.removeFromBatch', { id })}
          className="font-medium text-[var(--color-ink-soft)] underline underline-offset-2 hover:text-[var(--color-ink)] hover:no-underline"
        >
          {t('scanDesk.review.remove')}
        </button>
      </div>
      {otherClinic && (
        <Alert kind="info">{t('scanDesk.review.otherClinic')}</Alert>
      )}
      {voucher ? (
        <VoucherRow
          v={voucher}
          actions={['claim', 'settle']}
          disabled={disabled}
          requirePatientMatch
          staffNote
        />
      ) : error && !isLoading ? (
        <Alert>{t('scanDesk.review.loadFailed', { id })}</Alert>
      ) : (
        <Card className="p-4 text-xs text-[var(--color-ink-soft)]">
          {t('scanDesk.review.loading', { id })}
        </Card>
      )}
    </div>
  );
}
