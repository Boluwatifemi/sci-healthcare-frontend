'use client';

import { useEffect, useState } from 'react';

import { useLocaleContext } from '@/i18n/LocaleContext';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function PwaInstallPrompt() {
  const { t } = useLocaleContext();
  const [installEvent, setInstallEvent] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => setInstallEvent(null);

    window.addEventListener(
      'beforeinstallprompt',
      onBeforeInstallPrompt as EventListener,
    );
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener(
        'beforeinstallprompt',
        onBeforeInstallPrompt as EventListener,
      );
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  async function install() {
    if (!installEvent) return;
    setError(false);
    try {
      await installEvent.prompt();
      await installEvent.userChoice;
      setInstallEvent(null);
    } catch {
      setError(true);
    }
  }

  if (!installEvent) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-0 z-[55] flex justify-center p-4 sm:justify-end sm:p-6"
    >
      <div className="flex w-full max-w-sm items-center gap-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] px-4 py-3 text-sm text-[var(--color-ink)] shadow-lg">
        <p className="min-w-0 flex-1">
          {error ? t('common.installFailed') : t('common.installAvailable')}
        </p>
        <button
          type="button"
          onClick={() => void install()}
          className="min-h-11 flex-none rounded-md px-2 py-1 font-semibold underline underline-offset-2"
        >
          {t('common.installApp')}
        </button>
      </div>
    </div>
  );
}
