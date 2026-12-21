import { toBaseUnits, validateAmountInput } from '@/lib/amounts';

export type VoucherAdvancedFilterKey =
  | 'fromDate'
  | 'toDate'
  | 'minAmount'
  | 'maxAmount'
  | 'serviceCode';

export function VoucherAdvancedFilters({
  fromDate,
  toDate,
  minAmount,
  maxAmount,
  serviceCode,
  services,
  onChange,
}: {
  fromDate: string;
  toDate: string;
  minAmount: string;
  maxAmount: string;
  serviceCode: string;
  services: Array<{ code: number; label: string }>;
  onChange: (key: VoucherAdvancedFilterKey, value: string) => void;
}) {
  const minError = minAmount ? validateAmountInput(minAmount, 0n) : null;
  const maxError = maxAmount ? validateAmountInput(maxAmount, 0n) : null;
  const dateError =
    fromDate && toDate && fromDate > toDate
      ? 'The start date must be on or before the end date.'
      : null;
  const amountRangeError =
    !minError &&
    !maxError &&
    minAmount &&
    maxAmount &&
    toBaseUnits(minAmount) > toBaseUnits(maxAmount)
      ? 'Minimum amount must not exceed maximum amount.'
      : null;

  return (
    <div className="space-y-2">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="block">
          <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
            From date
          </span>
          <input
            type="date"
            value={fromDate}
            onChange={(event) => onChange('fromDate', event.target.value)}
            aria-invalid={Boolean(dateError)}
            className="mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
          />
        </label>
        <label className="block">
          <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
            To date
          </span>
          <input
            type="date"
            value={toDate}
            onChange={(event) => onChange('toDate', event.target.value)}
            aria-invalid={Boolean(dateError)}
            className="mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
          />
        </label>
        <label className="block">
          <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
            Min amount (USDC)
          </span>
          <input
            inputMode="decimal"
            value={minAmount}
            onChange={(event) => onChange('minAmount', event.target.value)}
            aria-invalid={Boolean(minError)}
            className="mono mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
          />
          {minError && <span className="mt-1 block text-xs text-red-600">{minError}</span>}
        </label>
        <label className="block">
          <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
            Max amount (USDC)
          </span>
          <input
            inputMode="decimal"
            value={maxAmount}
            onChange={(event) => onChange('maxAmount', event.target.value)}
            aria-invalid={Boolean(maxError)}
            className="mono mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
          />
          {maxError && <span className="mt-1 block text-xs text-red-600">{maxError}</span>}
        </label>
        <label className="block">
          <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
            Service type
          </span>
          <select
            value={serviceCode}
            onChange={(event) => onChange('serviceCode', event.target.value)}
            className="mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
          >
            <option value="">All services</option>
            {services.map((service) => (
              <option key={service.code} value={service.code}>
                {service.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {dateError && <p className="text-xs text-red-600">{dateError}</p>}
      {amountRangeError && <p className="text-xs text-red-600">{amountRangeError}</p>}
    </div>
  );
}
