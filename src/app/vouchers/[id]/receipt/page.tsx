'use client';

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { use } from 'react';

import { SkeletonDetail } from '@/components/Skeleton';
import { Alert, Button, Card, Field } from '@/components/ui';
import { useLocaleContext } from '@/i18n/LocaleContext';
import { formatDate } from '@/lib/amounts';
import { ApiError } from '@/lib/api';
import { useVoucher } from '@/lib/hooks';
import { buildPdf } from '@/lib/simple-pdf';

/**
 * Printable care receipt for a settled voucher (#546).
 *
 * Shows only what the public receipt already carries: voucher number, clinic,
 * service, amount and settlement date. The patient reference is never shown,
 * printed or put in the PDF, and the voucher id in the URL is the only
 * identifier. Print uses the browser's print dialog with the page controls
 * hidden; the PDF is built in the browser and never uploaded.
 */
export default function ReceiptPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { t, locale } = useLocaleContext();
  const validId = /^[1-9]\d*$/.test(id);
  const { voucher: v, error, rawError } = useVoucher(validId ? id : undefined);

  if (!validId) notFound();
  if (rawError instanceof ApiError && rawError.status === 404) notFound();
  if (error) return <Alert>{error}</Alert>;
  if (!v) return <SkeletonDetail />;
  if (!v.receipt) {
    return (
      <Alert>
        {t('receiptView.notSettled')}{' '}
        <Link href={`/vouchers/${id}`} className="underline">
          {t('receiptView.back')}
        </Link>
      </Alert>
    );
  }

  const r = v.receipt;
  const rows: [string, string][] = [
    [t('receiptView.voucher'), `#${r.voucherId}`],
    [t('receiptView.clinic'), r.providerName ?? r.providerAddress],
    [t('receiptView.service'), r.serviceLabel ?? String(r.serviceCode)],
    [t('receiptView.amount'), `$${r.amountDisplay}`],
    [t('receiptView.settled'), formatDate(r.settledAt, locale)],
  ];

  function downloadPdf() {
    const bytes = buildPdf([
      t('receiptView.title'),
      ...rows.map(([label, value]) => `${label}: ${value}`),
    ]);
    const url = URL.createObjectURL(
      new Blob([bytes as BlobPart], { type: 'application/pdf' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `receipt-${r.voucherId}.pdf`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Card className="space-y-4 p-6 print:border-none print:p-0 print:shadow-none">
        <h1 className="text-2xl font-semibold">{t('receiptView.title')}</h1>
        {rows.map(([label, value]) => (
          <Field key={label} label={label}>
            {value}
          </Field>
        ))}
      </Card>
      <div className="flex flex-wrap gap-2 print:hidden">
        <Button onClick={() => window.print()}>{t('receiptView.print')}</Button>
        <Button variant="ghost" onClick={downloadPdf}>
          {t('receiptView.pdf')}
        </Button>
        <Link
          href={`/vouchers/${id}`}
          className="self-center text-sm underline"
        >
          {t('receiptView.back')}
        </Link>
      </div>
    </div>
  );
}
