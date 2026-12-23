import type { Service } from '@sci-healthcare/client';
import { useState } from 'react';

import { useToast } from '@/components/Toast';
import { Button, Card } from '@/components/ui';
import { toAmountInput, toBaseUnits } from '@/lib/amounts';
import {
  earliestEffectiveAt,
  fromDateTimeLocalValue,
  isNoticeLongEnough,
  toDateTimeLocalValue,
} from '@/lib/price-notice';

export interface ClinicPriceScheduleSectionProps {
  services: Service[];
  now: number;
  submitting: boolean;
  onSchedule: (code: number, price: bigint, effectiveAt: number) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/** Schedules a service price with the contract's notice period (#282). */
export function ClinicPriceScheduleSection({
  services,
  now,
  submitting,
  onSchedule,
  t,
}: ClinicPriceScheduleSectionProps) {
  const toast = useToast();
  const [scheduledCode, setScheduledCode] = useState('');
  const [scheduledPrice, setScheduledPrice] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const minScheduleAt = toDateTimeLocalValue(
    earliestEffectiveAt(Math.floor(now / 1000)),
  );

  function schedulePriceChange() {
    const effectiveAt = fromDateTimeLocalValue(scheduledAt);
    if (
      effectiveAt === null ||
      !isNoticeLongEnough(effectiveAt, Math.floor(Date.now() / 1000))
    ) {
      toast.error(t('clinic.priceNoticeError'));
      return;
    }
    let newPrice: bigint;
    try {
      newPrice = toBaseUnits(scheduledPrice);
    } catch {
      toast.error(t('clinic.priceSchedulePrice'));
      return;
    }
    if (!scheduledCode || newPrice <= 0n) {
      toast.error(t('clinic.priceSchedulePrice'));
      return;
    }
    onSchedule(Number(scheduledCode), newPrice, effectiveAt);
  }

  return (
    <Card className="space-y-3 p-5">
      <div>
        <h2 className="font-medium">{t('clinic.priceSchedule')}</h2>
        <p className="mt-1 text-xs text-[var(--color-ink-soft)]">
          {t('clinic.priceScheduleNote')}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-xs text-[var(--color-ink-soft)]">
          {t('clinic.priceScheduleService')}
          <select
            value={scheduledCode}
            onChange={(e) => {
              const next = e.target.value;
              setScheduledCode(next);
              const service = services.find((s) => String(s.code) === next);
              if (service) setScheduledPrice(toAmountInput(service.price));
            }}
            className="mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
          >
            <option value="">—</option>
            {services.map((service) => (
              <option key={service.code} value={service.code}>
                {service.label} ({service.code})
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs text-[var(--color-ink-soft)]">
          {t('clinic.priceSchedulePrice')}
          <input
            value={scheduledPrice}
            onChange={(e) => setScheduledPrice(e.target.value)}
            inputMode="decimal"
            className="mono mt-1 w-full rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm"
          />
        </label>
        <label className="block text-xs text-[var(--color-ink-soft)]">
          {t('clinic.priceScheduleWhen')}
          <input
            type="datetime-local"
            value={scheduledAt}
            min={minScheduleAt}
            onChange={(e) => setScheduledAt(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm"
          />
        </label>
      </div>
      <Button
        disabled={
          submitting || !scheduledCode || !scheduledPrice || !scheduledAt
        }
        onClick={schedulePriceChange}
      >
        {submitting ? t('common.confirming') : t('clinic.priceScheduleSubmit')}
      </Button>
    </Card>
  );
}
