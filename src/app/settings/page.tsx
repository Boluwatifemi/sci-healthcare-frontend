'use client';

import { DeviceKeys } from '@/components/DeviceKeys';
import { useLocaleContext } from '@/i18n/LocaleContext';

/** Settings for this browser: its name and the patient keys it holds (#509). */
export default function SettingsPage() {
  const { t } = useLocaleContext();
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">
          {t('settings.title')}
        </h1>
        <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
          {t('settings.intro')}
        </p>
      </header>
      <DeviceKeys />
    </div>
  );
}
