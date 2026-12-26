'use client';

import { useCallback, useEffect, useState } from 'react';

import { useToast } from '@/components/Toast';
import { Alert, Button, Modal } from '@/components/ui';
import { useLocaleContext } from '@/i18n/LocaleContext';
import {
  renderVoucherImage,
  voucherImageContent,
  type VoucherImageInput,
} from '@/lib/voucher-image';

type Picture = { file: File; url: string };

function canCopyImages(): boolean {
  return (
    typeof ClipboardItem !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function'
  );
}

function canShareFile(file: File): boolean {
  return (
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  );
}

/**
 * Turns the voucher into a picture to share, copy or save (#507).
 *
 * The preview is the point of the dialog: whoever sends the picture sees
 * exactly what it says first. Share and copy are offered only where the
 * browser supports them for images; saving works everywhere.
 */
export function VoucherImageButton({
  voucher,
  hasPresenceCode,
  className = '',
}: {
  voucher: VoucherImageInput;
  /** The voucher also needs a code the picture leaves out (#285). */
  hasPresenceCode: boolean;
  className?: string;
}) {
  const { t, locale } = useLocaleContext();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [picture, setPicture] = useState<Picture | null>(null);
  const [failed, setFailed] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  // The browser keeps the picture in memory until its URL is revoked.
  useEffect(() => {
    if (!picture) return;
    return () => URL.revokeObjectURL(picture.url);
  }, [picture]);

  async function show() {
    setPicture(null);
    setFailed(false);
    setOpen(true);
    try {
      const blob = await renderVoucherImage(
        voucherImageContent(voucher, window.location.origin, t),
        locale,
      );
      const file = new File([blob], `voucher-${voucher.voucherId}.png`, {
        type: 'image/png',
      });
      setPicture({ file, url: URL.createObjectURL(blob) });
    } catch {
      setFailed(true);
    }
  }

  async function share({ file }: Picture) {
    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      // Closing the share sheet is a choice, not a failure.
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        toast.error(t('voucherImage.shareFailed'));
      }
    }
  }

  async function copy({ file }: Picture) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ [file.type]: file }),
      ]);
      toast.success(t('voucherImage.copied'));
    } catch {
      toast.error(t('voucherImage.copyFailed'));
    }
  }

  function save({ file, url }: Picture) {
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
  }

  return (
    <>
      <button type="button" onClick={() => void show()} className={className}>
        {t('voucherImage.action')}
      </button>
      <Modal
        open={open}
        onClose={close}
        title={t('voucherImage.title', { id: voucher.voucherId })}
        actions={
          picture && (
            <>
              {canShareFile(picture.file) && (
                <Button onClick={() => void share(picture)}>
                  {t('voucherImage.share')}
                </Button>
              )}
              {canCopyImages() && (
                <Button variant="ghost" onClick={() => void copy(picture)}>
                  {t('voucherImage.copy')}
                </Button>
              )}
              <Button variant="ghost" onClick={() => save(picture)}>
                {t('voucherImage.save')}
              </Button>
            </>
          )
        }
      >
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-[var(--color-ink-soft)]">
            {t('voucherImage.note')}
          </p>
          {hasPresenceCode && (
            <Alert kind="info">{t('voucherImage.presenceNote')}</Alert>
          )}
          {failed ? (
            <Alert>{t('voucherImage.failed')}</Alert>
          ) : picture ? (
            // A local blob: next/image would have nothing to optimise.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={picture.url}
              alt={t('voucherImage.alt', { id: voucher.voucherId })}
              className="mx-auto h-auto max-h-[50vh] w-auto rounded-lg border border-[var(--color-line)]"
            />
          ) : (
            <p role="status">{t('common.loading')}</p>
          )}
        </div>
      </Modal>
    </>
  );
}
