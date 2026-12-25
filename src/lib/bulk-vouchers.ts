import { validateAmountInput } from './amounts';
import type { Provider } from './api';
import { expiresAtFromDate } from './expiry';

export const MAX_BULK_VOUCHERS = 50;
export const BULK_VOUCHER_HEADERS = [
  'beneficiaryRef',
  'provider',
  'serviceCode',
  'amount',
  'expiresAt',
] as const;

export type BulkVoucherDraft = {
  beneficiaryRef: string;
  provider: string;
  serviceCode: string;
  amount: string;
  expiresAt: string;
};

function parseCsvRecords(source: string): string[][] {
  const text = source.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let quoted = false;
  let closedQuote = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
          closedQuote = true;
        }
      } else {
        field += character;
      }
      continue;
    }

    if (
      closedQuote &&
      character !== ',' &&
      character !== '\r' &&
      character !== '\n'
    ) {
      throw new Error('CSV contains unexpected text after a quoted field.');
    }
    if (character === '"') {
      if (field.length > 0)
        throw new Error('CSV contains an unexpected quote.');
      quoted = true;
      continue;
    }
    if (character === ',') {
      record.push(field);
      field = '';
      closedQuote = false;
      continue;
    }
    if (character === '\r' || character === '\n') {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      record.push(field);
      if (record.some((value) => value.trim() !== '')) records.push(record);
      record = [];
      field = '';
      closedQuote = false;
      continue;
    }
    field += character;
  }

  if (quoted) throw new Error('CSV contains an unterminated quoted field.');
  record.push(field);
  if (record.some((value) => value.trim() !== '')) records.push(record);
  return records;
}

export function parseBulkVoucherCsv(source: string): BulkVoucherDraft[] {
  const records = parseCsvRecords(source);
  const header = records.shift()?.map((value) => value.trim());
  if (
    !header ||
    header.length !== BULK_VOUCHER_HEADERS.length ||
    !BULK_VOUCHER_HEADERS.every((name) => header.includes(name))
  ) {
    throw new Error(
      `CSV header must contain exactly: ${BULK_VOUCHER_HEADERS.join(', ')}.`,
    );
  }
  if (records.length === 0) throw new Error('CSV contains no voucher rows.');
  if (records.length > MAX_BULK_VOUCHERS) {
    throw new Error(
      `CSV may contain at most ${MAX_BULK_VOUCHERS} voucher rows.`,
    );
  }

  const indexes = Object.fromEntries(
    BULK_VOUCHER_HEADERS.map((name) => [name, header.indexOf(name)]),
  ) as Record<(typeof BULK_VOUCHER_HEADERS)[number], number>;

  return records.map((record, rowIndex) => {
    if (record.length !== header.length) {
      throw new Error(
        `CSV row ${rowIndex + 2} must contain ${header.length} fields.`,
      );
    }
    return {
      beneficiaryRef: record[indexes.beneficiaryRef]!.trim(),
      provider: record[indexes.provider]!.trim(),
      serviceCode: record[indexes.serviceCode]!.trim(),
      amount: record[indexes.amount]!.trim(),
      expiresAt: record[indexes.expiresAt]!.trim(),
    };
  });
}

export function validateBulkVoucherDraft(
  draft: BulkVoucherDraft,
  providers: Pick<Provider, 'address' | 'services'>[],
  nowMs = Date.now(),
): string | null {
  const beneficiaryRef = draft.beneficiaryRef.trim().replace(/^0x/i, '');
  if (!/^[0-9a-f]{64}$/i.test(beneficiaryRef)) {
    return 'Beneficiary reference must be 64 hexadecimal characters.';
  }

  const provider = providers.find((item) => item.address === draft.provider);
  if (!provider) return 'Choose an active clinic from the list.';

  if (!/^\d+$/.test(draft.serviceCode.trim())) {
    return 'Choose a valid service code.';
  }
  const serviceCode = Number(draft.serviceCode);
  const service = provider.services.find(
    (item) => item.code === serviceCode && item.active !== false,
  );
  if (!service) return 'Choose an active service offered by this clinic.';

  const amountError = validateAmountInput(draft.amount, BigInt(service.price));
  if (amountError) return amountError;

  const expiresAt = expiresAtFromDate(draft.expiresAt.trim());
  if (expiresAt === null) return 'Choose a valid expiry date.';
  if (expiresAt * 1000 <= nowMs) return 'Expiry date must be in the future.';

  return null;
}
