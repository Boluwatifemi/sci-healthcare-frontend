'use client';

import { useCallback, useState } from 'react';

import { useLocaleContext } from '@/i18n/LocaleContext';
import { clearLocalData, serialiseLocalData } from '@/lib/local-data';

import { Alert, Button, Modal } from './ui';

/** Export or clear the shortcuts saved on this device (#515). */
export function LocalDataControls() {
  const { t } = useLocaleContext();
  const [confirming, setConfirming] = useState(false);
  const [cleared, setCleared] = useState<boolean | null>(null);
  const close = useCallback(() => setConfirming(false), []);

  function download() {
    const url = URL.createObjectURL(
      new Blob([serialiseLocalData()], { type: 'application/json' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'sci-healthcare-shortcuts.json';
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-3 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] p-4">
      <div>
        <h3 className="text-sm font-medium">{t('localData.title')}</h3>
        <p className="mt-1 text-xs leading-relaxed text-[var(--color-ink-soft)]">
          {t('localData.note')}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" onClick={download}>
          {t('localData.export')}
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setCleared(null);
            setConfirming(true);
          }}
        >
          {t('localData.clear')}
        </Button>
      </div>
      {cleared !== null && (
        <Alert kind={cleared ? 'success' : 'error'}>
          {t(cleared ? 'localData.cleared' : 'localData.clearFailed')}
        </Alert>
      )}
      <Modal
        open={confirming}
        onClose={close}
        title={t('localData.confirmTitle')}
        actions={
          <>
            <Button
              variant="danger"
              onClick={() => {
                setCleared(clearLocalData());
                close();
              }}
            >
              {t('localData.confirm')}
            </Button>
            <Button variant="ghost" onClick={close}>
              {t('filterPresets.cancel')}
            </Button>
          </>
        }
      >
        <p>{t('localData.confirmBody')}</p>
      </Modal>
    </div>
  );
}
