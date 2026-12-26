import type { Voucher } from './api';
import { formatUsdc } from './amounts';
import type { Locale } from '@/i18n/config';
import { translate } from '@/i18n/translate';

/**
 * A voucher as plain text, for sharing where a link will not open (#503):
 * an SMS, a printed note, a chat that strips previews, a phone read aloud.
 *
 * The input is narrowed to exactly the five public fields the summary is
 * allowed to carry, so the patient reference (`beneficiaryRef`), the
 * funder's address, a presence code or a staff note cannot reach it even by
 * mistake — the type has nowhere to put them. Everything else is public on
 * the ledger already, but the patient reference is the one value that links
 * a voucher to a person, and it never leaves the voucher page.
 */
export type VoucherSummaryFields = Pick<
  Voucher,
  'id' | 'provider' | 'serviceCode' | 'serviceLabel' | 'amount' | 'status'
>;

/**
 * Clinic names and service labels are free text chosen on chain. Folding
 * control characters (newlines included) to a space keeps one field per
 * line, so a name cannot forge an extra "Status:" line in what was copied.
 */
function oneLine(text: string): string {
  // eslint-disable-next-line no-control-regex -- stripping them is the point
  return text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** The voucher's localized, line-per-field text summary. */
export function voucherSummaryText(
  voucher: VoucherSummaryFields,
  locale: Locale,
): string {
  const t = (key: string, params?: Record<string, string | number>) =>
    translate(locale, `voucherCopy.${key}`, params);

  const clinic = oneLine(voucher.provider.name ?? '') || voucher.provider.address;
  const label = oneLine(voucher.serviceLabel ?? '');
  const service = label
    ? t('serviceValue', { label, code: voucher.serviceCode })
    : t('serviceCodeOnly', { code: voucher.serviceCode });

  // Each line is one whole message, so a language that puts a space before
  // the colon (French) or orders it differently does so in its catalogue.
  return [
    t('heading', { id: voucher.id }),
    t('clinicLine', { value: clinic }),
    t('serviceLine', { value: service }),
    t('amountLine', { value: t('amountValue', { amount: formatUsdc(voucher.amount, locale) }) }),
    t('statusLine', { value: t(`statuses.${voucher.status}`) }),
  ].join('\n');
}
