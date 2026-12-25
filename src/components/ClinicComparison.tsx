'use client';

import { DataTable, type DataTableColumn } from '@/components/DataTable';
import { Button, Card } from '@/components/ui';
import { useLocaleContext } from '@/i18n/LocaleContext';
import { formatUsdc } from '@/lib/amounts';
import type { Provider } from '@/lib/api';
import { compareClinics, type ComparisonRow } from '@/lib/clinic-compare';

/** Pinned clinics side by side, sortable on every column (#545). */
export function ClinicComparison({
  providers,
  pinned,
  onUnpin,
}: {
  providers: Provider[];
  pinned: readonly string[];
  onUnpin: (address: string) => void;
}) {
  const { t } = useLocaleContext();
  const { rows, services } = compareClinics(providers, pinned);
  if (rows.length === 0) return null;

  const columns: DataTableColumn<ComparisonRow>[] = [
    {
      key: 'name',
      header: t('clinicCompare.clinic'),
      accessor: (r) => r.name,
      render: (r) => (
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{r.name}</span>
          <Button
            variant="ghost"
            onClick={() => onUnpin(r.address)}
            aria-label={t('clinicCompare.unpinName', { name: r.name })}
          >
            {t('clinicCompare.unpin')}
          </Button>
        </span>
      ),
    },
    {
      key: 'country',
      header: t('clinicCompare.country'),
      accessor: (r) => r.country,
    },
    {
      key: 'distance',
      header: t('clinicCompare.distance', { name: rows[0]!.name }),
      accessor: (r) => r.distance,
      align: 'right',
      render: (r) =>
        r.distance === null ? '—' : `${Math.round(r.distance)} km`,
    },
    ...services.map(([code, label]): DataTableColumn<ComparisonRow> => ({
      key: `service-${code}`,
      header: label,
      accessor: (r) => r.prices[code],
      align: 'right',
      render: (r) => {
        const price = r.prices[code];
        return price === undefined
          ? t('clinicCompare.notOffered')
          : `$${formatUsdc(String(price))}`;
      },
    })),
  ];

  return (
    <Card className="overflow-x-auto p-4">
      <h3 className="mb-2 font-medium">{t('clinicCompare.title')}</h3>
      <DataTable
        caption={t('clinicCompare.title')}
        columns={columns}
        rows={rows}
        getRowKey={(r) => r.address}
      />
    </Card>
  );
}
