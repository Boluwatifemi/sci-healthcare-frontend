'use client';

import Link from 'next/link';
import { useCallback, useState } from 'react';

import { useLocaleContext } from '@/i18n/LocaleContext';
import { localIdentity } from '@/lib/beneficiary';
import {
  DEVICE_NAME_MAX,
  setDeviceName,
  useDeviceName,
} from '@/lib/device-name';
import { useSavedIdentity } from '@/lib/useSavedIdentity';
import { Alert, Button, Card, Modal } from '@/components/ui';

/**
 * This device and the patient keys saved on it (#509): name it, see what it
 * holds, and forget the keys. Forgetting is offered while the keys are locked
 * too — it is the only way out of a lost passphrase.
 */
export function DeviceKeys() {
  const { t } = useLocaleContext();
  const name = useDeviceName();
  const saved = useSavedIdentity();
  // Null until edited, so the field follows the stored name.
  const [draft, setDraft] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [status, setStatus] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const closeConfirm = useCallback(() => setConfirming(false), []);

  const hasKeys = saved.encrypted || saved.patients.length > 0;
  const deviceLabel = name || t('settings.device.unnamed');

  function saveName(event: React.FormEvent) {
    event.preventDefault();
    const ok = setDeviceName(draft ?? name);
    if (ok) setDraft(null);
    setStatus(
      ok
        ? { kind: 'success', text: t('settings.device.nameSaved') }
        : { kind: 'error', text: t('settings.device.storageBlocked') },
    );
  }

  function forgetKeys() {
    const ok = localIdentity.forgetAll();
    setConfirming(false);
    setStatus(
      ok
        ? {
            kind: 'success',
            text: t('settings.keys.forgotten', { device: deviceLabel }),
          }
        : { kind: 'error', text: t('settings.device.storageBlocked') },
    );
  }

  return (
    <div className="space-y-6">
      <div aria-live="polite">
        {status && <Alert kind={status.kind}>{status.text}</Alert>}
      </div>

      <Card className="space-y-3 p-5">
        <h2 className="text-base font-semibold">
          {t('settings.device.title')}
        </h2>
        <p className="text-sm text-[var(--color-ink-soft)]">
          {t('settings.device.intro')}
        </p>
        <form
          onSubmit={saveName}
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
        >
          <label className="block min-w-0 flex-1">
            <span className="text-xs tracking-wide text-[var(--color-ink-soft)] uppercase">
              {t('settings.device.nameLabel')}
            </span>
            <input
              value={draft ?? name}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={DEVICE_NAME_MAX}
              autoComplete="off"
              placeholder={t('settings.device.namePlaceholder')}
              className="mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
            />
          </label>
          <Button type="submit" variant="ghost" className="whitespace-nowrap">
            {t('settings.device.saveName')}
          </Button>
        </form>
      </Card>

      <Card className="space-y-4 p-5">
        <h2 className="text-base font-semibold">
          {t('settings.keys.title', { device: deviceLabel })}
        </h2>
        <p className="text-sm" data-testid="device-keys-summary">
          {!hasKeys
            ? t('settings.keys.none')
            : saved.locked
              ? t('settings.keys.locked')
              : t('settings.keys.count', { count: saved.patients.length })}
        </p>
        {hasKeys && !saved.locked && (
          <p className="text-sm text-[var(--color-ink-soft)]">
            {t(
              saved.encrypted
                ? 'settings.keys.encrypted'
                : 'settings.keys.unprotected',
            )}
          </p>
        )}
        <p className="text-sm text-[var(--color-ink-soft)]">
          {t('settings.keys.otherDevices')}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {hasKeys && (
            <Button variant="danger" onClick={() => setConfirming(true)}>
              {t('settings.keys.forget')}
            </Button>
          )}
          <Link
            href="/my"
            className="text-sm font-medium text-[var(--color-brand)] underline underline-offset-2"
          >
            {t('settings.keys.manage')}
          </Link>
        </div>
      </Card>

      <Modal
        open={confirming}
        onClose={closeConfirm}
        title={t('settings.keys.confirmTitle', { device: deviceLabel })}
        actions={
          <>
            <Button variant="danger" onClick={forgetKeys}>
              {t('settings.keys.confirm')}
            </Button>
            <Button variant="ghost" onClick={closeConfirm}>
              {t('common.cancel')}
            </Button>
          </>
        }
      >
        <p>{t('settings.keys.confirmBody')}</p>
      </Modal>
    </div>
  );
}
