import { useState } from 'react';

import { useToast } from '@/components/Toast';
import { Button, Card } from '@/components/ui';

const U32_MAX = 0xffffffff;

export interface ClinicCapacitySectionProps {
  /** The contract's declared maximum; 0 means no limit. */
  capacity: number | undefined;
  submitting: boolean;
  onSave: (maxOutstanding: number) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/** The most open vouchers this clinic accepts at once (#284). */
export function ClinicCapacitySection({
  capacity,
  submitting,
  onSave,
  t,
}: ClinicCapacitySectionProps) {
  const toast = useToast();
  const [capacityInput, setCapacityInput] = useState('');

  function saveCapacity() {
    const value = Number(capacityInput);
    if (
      capacityInput.trim() === '' ||
      !Number.isInteger(value) ||
      value < 0 ||
      value > U32_MAX
    ) {
      toast.error(t('clinic.capacityPlaceholder'));
      return;
    }
    onSave(value);
  }

  return (
    <Card className="space-y-3 p-5">
      <div>
        <h2 className="font-medium">{t('clinic.capacity')}</h2>
        <p className="mt-1 text-xs text-[var(--color-ink-soft)]">
          {t('clinic.capacityNote')}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <input
          value={capacityInput}
          onChange={(e) => setCapacityInput(e.target.value.replace(/\D/g, ''))}
          placeholder={
            capacity !== undefined
              ? String(capacity)
              : t('clinic.capacityPlaceholder')
          }
          inputMode="numeric"
          aria-label={t('clinic.capacity')}
          className="mono w-40 rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm"
        />
        <Button
          disabled={submitting || capacityInput === ''}
          onClick={saveCapacity}
        >
          {submitting ? t('common.confirming') : t('clinic.capacitySave')}
        </Button>
        <span className="text-xs text-[var(--color-ink-soft)]">
          {t('clinic.capacityUnlimited')}
        </span>
      </div>
    </Card>
  );
}
