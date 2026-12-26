import type { Provider } from './api';
import { toBaseUnits } from './amounts';
import { expiresAtFromDate, SECONDS_PER_DAY } from './expiry';

/**
 * Bulk funding from a recipients file (#494).
 *
 * A funder with a list of patients (a CSV export from a programme
 * spreadsheet, or JSON from another system) loads it here to pre-build one
 * voucher per row for review before anything is signed. Everything happens in
 * the browser: the file is read locally, patient references and keys are only
 * ever hashed into a `beneficiaryRef` at signing time, and nothing in the file
 * is sent to the API.
 *
 * Pure, so the format and every validation rule are unit-tested without a DOM
 * or a wallet. Issues carry a message *code* plus parameters rather than
 * English text, so the review screen shows them in the visitor's language.
 *
 * Columns (CSV header names, case-insensitive; JSON uses the same names or
 * their camelCase forms):
 *
 * | column            | required | meaning                                    |
 * | ----------------- | -------- | ------------------------------------------ |
 * | `patient`         | yes      | patient reference (never leaves the device)|
 * | `clinic`          | yes      | clinic Stellar address (`G…`)              |
 * | `service`         | yes      | service code listed by that clinic         |
 * | `amount`          | no       | USDC; defaults to the listed price         |
 * | `expires_on`      | no       | `YYYY-MM-DD`; the voucher is valid through |
 * | `expires_in_days` | no       | whole days from now; default 30            |
 * | `key`             | no       | patient key; defaults to the batch key     |
 */

/** Rows beyond this are rejected: each row is its own signature. */
export const MAX_IMPORT_ROWS = 200;

/** Larger files are refused before parsing. */
export const MAX_IMPORT_BYTES = 512 * 1024;

/** Default attendance window when a row gives no expiry. */
export const DEFAULT_IMPORT_EXPIRY_DAYS = 30;

/** Longest `expires_in_days` accepted; guards against a unit mix-up. */
export const MAX_IMPORT_EXPIRY_DAYS = 3650;

/** Minimum patient key length, matching `beneficiaryRef`. */
export const MIN_KEY_LENGTH = 32;

const U32_MAX = 4_294_967_295;

export type ImportField =
  | 'patient'
  | 'clinic'
  | 'service'
  | 'amount'
  | 'expiresOn'
  | 'expiresInDays'
  | 'key';

/** Message codes, translated under `import.issues.<code>`. */
export type ImportIssueCode =
  | 'emptyFile'
  | 'tooLarge'
  | 'tooManyRows'
  | 'unreadableJson'
  | 'notAList'
  | 'notAnObject'
  | 'unclosedQuote'
  | 'missingColumn'
  | 'missingValue'
  | 'invalidClinic'
  | 'unknownClinic'
  | 'inactiveClinic'
  | 'invalidService'
  | 'unknownService'
  | 'inactiveService'
  | 'invalidAmount'
  | 'tooManyDecimals'
  | 'belowPrice'
  | 'invalidDate'
  | 'pastDate'
  | 'invalidDays'
  | 'bothExpiries'
  | 'shortKey'
  | 'noKey'
  | 'duplicate';

export type ImportIssue = {
  /**
   * The 1-based line (CSV, counting the header) or item (JSON) the issue is
   * on; 0 for an issue with the file as a whole.
   */
  line: number;
  field?: ImportField;
  code: ImportIssueCode;
  params?: Record<string, string | number>;
};

/** One validated recipient, ready to be turned into a `create_voucher` call. */
export type ImportedRecipient = {
  line: number;
  patient: string;
  /** The row's own key, or null to use the batch key. */
  key: string | null;
  clinic: string;
  clinicName: string;
  serviceCode: number;
  serviceLabel: string;
  /** USDC base units. */
  amount: bigint;
  /** Unix seconds, the value `create_voucher` takes. */
  expiresAt: number;
};

export type ImportResult = {
  format: 'csv' | 'json';
  recipients: ImportedRecipient[];
  issues: ImportIssue[];
  /** Rows read from the file, valid or not (blank CSV lines excluded). */
  rowCount: number;
};

export type ImportOptions = {
  /** Clinics to validate against; usually the active directory. */
  providers: readonly Provider[];
  /** Whether a batch key will be supplied for rows without their own. */
  hasBatchKey?: boolean;
  nowMs?: number;
};

/** Header aliases, normalised (lower case, no spaces, dashes or underscores). */
const FIELD_ALIASES: Record<ImportField, readonly string[]> = {
  patient: [
    'patient',
    'patientref',
    'patientreference',
    'patientid',
    'identifier',
  ],
  clinic: ['clinic', 'clinicaddress', 'provider', 'provideraddress'],
  service: ['service', 'servicecode', 'code'],
  amount: ['amount', 'amountusdc', 'usdc'],
  expiresOn: ['expireson', 'expires', 'expiry', 'expirydate', 'attendby'],
  expiresInDays: ['expiresindays', 'expirydays', 'days'],
  key: ['key', 'patientkey', 'secret', 'hmackey'],
};

/**
 * An amount as written in the file, with a dot for the decimals. A comma is
 * only dropped where it groups thousands (`1,250.50`); in a semicolon-separated
 * file it is the decimal mark (`10,50`). Any other comma is left in, so the row
 * is reported: reading `10,50` as 1050 would move a hundred times the money.
 */
function normaliseAmount(value: string, decimalComma: boolean): string {
  const text = value.replace(/^\$/, '');
  if (decimalComma && /^\d+,\d+$/.test(text)) return text.replace(',', '.');
  return /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)
    ? text.replaceAll(',', '')
    : text;
}

function normaliseHeader(name: string): string {
  return name
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

function fieldForHeader(name: string): ImportField | null {
  const key = normaliseHeader(name);
  for (const [field, aliases] of Object.entries(FIELD_ALIASES) as Array<
    [ImportField, readonly string[]]
  >) {
    if (aliases.includes(key)) return field;
  }
  return null;
}

/**
 * The separator a spreadsheet used: a comma, or the semicolon that locales
 * with a decimal comma (French among them) export, or a tab. Read from the
 * header line, which never holds a quoted value worth counting.
 */
function detectDelimiter(source: string): ',' | ';' | '\t' {
  const header = source.split(/\r?\n/, 1)[0] ?? '';
  const count = (ch: string) => header.split(ch).length - 1;
  const candidates = [',', ';', '\t'] as const;
  return candidates.reduce(
    (best, ch) => (count(ch) > count(best) ? ch : best),
    ',',
  );
}

/**
 * RFC 4180 CSV: quoted fields may hold commas, doubled quotes and newlines.
 * Returns each record with the 1-based line it started on, or the line of
 * an unterminated quote.
 */
export function parseCsv(text: string): {
  records: Array<{ line: number; cells: string[] }>;
  unclosedAt: number | null;
} {
  const records: Array<{ line: number; cells: string[] }> = [];
  const source = text.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(source);
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let recordLine = 1;
  let quoteLine = 0;

  const endRecord = () => {
    cells.push(cell);
    records.push({ line: recordLine, cells });
    cells = [];
    cell = '';
  };

  for (let i = 0; i < source.length; i++) {
    const ch = source[i]!;
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        if (ch === '\n') line++;
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell.trim() === '') {
      cell = '';
      quoted = true;
      quoteLine = line;
    } else if (ch === delimiter) {
      cells.push(cell);
      cell = '';
    } else if (ch === '\r') {
      // Handled with the \n that follows, or as a lone old-Mac line ending.
      if (source[i + 1] !== '\n') {
        endRecord();
        line++;
        recordLine = line;
      }
    } else if (ch === '\n') {
      endRecord();
      line++;
      recordLine = line;
    } else {
      cell += ch;
    }
  }
  if (quoted) return { records, unclosedAt: quoteLine };
  if (cell !== '' || cells.length > 0) endRecord();
  return { records, unclosedAt: null };
}

type RawRow = {
  line: number;
  values: Partial<Record<ImportField, string>>;
  /** The file's locale writes decimals with a comma. */
  decimalComma?: boolean;
};

function rowsFromCsv(text: string, issues: ImportIssue[]): RawRow[] {
  const { records, unclosedAt } = parseCsv(text);
  if (unclosedAt !== null) {
    issues.push({ line: unclosedAt, code: 'unclosedQuote' });
    return [];
  }
  const nonBlank = records.filter((r) => r.cells.some((c) => c.trim() !== ''));
  const header = nonBlank[0];
  if (!header) {
    issues.push({ line: 0, code: 'emptyFile' });
    return [];
  }
  const columns = header.cells.map(fieldForHeader);
  for (const required of ['patient', 'clinic', 'service'] as const) {
    if (!columns.includes(required)) {
      issues.push({
        line: header.line,
        field: required,
        code: 'missingColumn',
        params: { column: required },
      });
    }
  }
  if (issues.length > 0) return [];

  const decimalComma =
    detectDelimiter(text.replace(/^\uFEFF/, '')) === ';';
  return nonBlank.slice(1).map((record) => {
    const values: Partial<Record<ImportField, string>> = {};
    columns.forEach((field, index) => {
      if (field && values[field] === undefined)
        values[field] = (record.cells[index] ?? '').trim();
    });
    return { line: record.line, values, decimalComma };
  });
}

function rowsFromJson(text: string, issues: ImportIssue[]): RawRow[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    issues.push({ line: 0, code: 'unreadableJson' });
    return [];
  }
  const list = Array.isArray(parsed)
    ? parsed
    : parsed &&
        typeof parsed === 'object' &&
        Array.isArray((parsed as { recipients?: unknown }).recipients)
      ? (parsed as { recipients: unknown[] }).recipients
      : null;
  if (!list) {
    issues.push({ line: 0, code: 'notAList' });
    return [];
  }

  const rows: RawRow[] = [];
  list.forEach((item, index) => {
    const line = index + 1;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      issues.push({ line, code: 'notAnObject' });
      return;
    }
    const values: Partial<Record<ImportField, string>> = {};
    for (const [name, value] of Object.entries(
      item as Record<string, unknown>,
    )) {
      const field = fieldForHeader(name);
      if (!field || values[field] !== undefined) continue;
      if (value === null || value === undefined) continue;
      values[field] = typeof value === 'string' ? value.trim() : String(value);
    }
    rows.push({ line, values });
  });
  return rows;
}

/** Whether the text looks like JSON rather than CSV. */
export function detectFormat(text: string, fileName = ''): 'csv' | 'json' {
  if (/\.json$/i.test(fileName)) return 'json';
  if (/\.(csv|tsv|txt)$/i.test(fileName)) return 'csv';
  const first = text.replace(/^\uFEFF/, '').trimStart()[0];
  return first === '[' || first === '{' ? 'json' : 'csv';
}

/** A Stellar account address: `G` and 55 base32 characters. */
export function isStellarAccount(value: string): boolean {
  return /^G[A-Z2-7]{55}$/.test(value);
}

function validateRow(
  row: RawRow,
  options: ImportOptions,
  providers: Map<string, Provider>,
  issues: ImportIssue[],
): ImportedRecipient | null {
  const { line, values } = row;
  const nowSec = Math.floor((options.nowMs ?? Date.now()) / 1000);
  const before = issues.length;
  const report = (
    field: ImportField,
    code: ImportIssueCode,
    params?: ImportIssue['params'],
  ) => issues.push({ line, field, code, ...(params ? { params } : {}) });

  const patient = values.patient ?? '';
  if (!patient) report('patient', 'missingValue', { column: 'patient' });

  const clinic = (values.clinic ?? '').toUpperCase();
  let provider: Provider | undefined;
  if (!clinic) report('clinic', 'missingValue', { column: 'clinic' });
  else if (!isStellarAccount(clinic))
    report('clinic', 'invalidClinic', { value: values.clinic ?? '' });
  else {
    provider = providers.get(clinic);
    if (!provider) report('clinic', 'unknownClinic', { value: clinic });
    else if (provider.status !== 'Active')
      report('clinic', 'inactiveClinic', { clinic: provider.name });
  }

  const serviceRaw = values.service ?? '';
  let serviceCode: number | null = null;
  if (!serviceRaw) report('service', 'missingValue', { column: 'service' });
  else if (!/^\d+$/.test(serviceRaw) || Number(serviceRaw) > U32_MAX)
    report('service', 'invalidService', { value: serviceRaw });
  else serviceCode = Number(serviceRaw);

  const service =
    provider && serviceCode !== null
      ? provider.services.find((s) => s.code === serviceCode)
      : undefined;
  if (provider && serviceCode !== null) {
    if (!service)
      report('service', 'unknownService', {
        code: serviceCode,
        clinic: provider.name,
      });
    else if (service.active === false)
      report('service', 'inactiveService', { service: service.label });
  }

  let amount: bigint | null = null;
  const amountRaw = normaliseAmount(
    values.amount ?? '',
    row.decimalComma === true,
  );
  if (amountRaw) {
    if (!/^\d+(\.\d+)?$/.test(amountRaw))
      report('amount', 'invalidAmount', { value: values.amount ?? '' });
    else if ((amountRaw.split('.')[1] ?? '').length > 7)
      report('amount', 'tooManyDecimals', { value: amountRaw });
    else amount = toBaseUnits(amountRaw);
  }
  if (service) {
    const price = BigInt(service.price);
    if (amount === null && !amountRaw) amount = price;
    else if (amount !== null && amount < price)
      report('amount', 'belowPrice', {
        price: service.priceDisplay || service.price,
      });
  }
  if (amount !== null && amount <= 0n)
    report('amount', 'invalidAmount', { value: values.amount ?? '' });

  let expiresAt: number | null = null;
  const on = values.expiresOn ?? '';
  const days = values.expiresInDays ?? '';
  if (on && days) report('expiresOn', 'bothExpiries');
  else if (on) {
    expiresAt = expiresAtFromDate(on);
    if (expiresAt === null) report('expiresOn', 'invalidDate', { value: on });
    else if (expiresAt <= nowSec)
      report('expiresOn', 'pastDate', { value: on });
  } else if (days) {
    const n = Number(days);
    if (!/^\d+$/.test(days) || n < 1 || n > MAX_IMPORT_EXPIRY_DAYS)
      report('expiresInDays', 'invalidDays', {
        value: days,
        max: MAX_IMPORT_EXPIRY_DAYS,
      });
    else expiresAt = nowSec + n * SECONDS_PER_DAY;
  } else {
    expiresAt = nowSec + DEFAULT_IMPORT_EXPIRY_DAYS * SECONDS_PER_DAY;
  }

  const key = values.key ? values.key : null;
  if (key !== null && key.length < MIN_KEY_LENGTH)
    report('key', 'shortKey', { min: MIN_KEY_LENGTH });
  if (key === null && options.hasBatchKey === false) report('key', 'noKey');

  if (
    issues.length > before ||
    !provider ||
    !service ||
    amount === null ||
    expiresAt === null
  ) {
    return null;
  }
  return {
    line,
    patient,
    key,
    clinic,
    clinicName: provider.name,
    serviceCode: service.code,
    serviceLabel: service.label,
    amount,
    expiresAt,
  };
}

/**
 * Reads a recipients file into validated rows plus a list of issues.
 *
 * Every row is checked independently, so one bad row never hides the
 * problems in another: the review screen lists them all at once. A row with
 * any issue is left out of `recipients`. Two rows funding the same patient for
 * the same service at the same clinic are flagged, since that is almost always
 * a pasted-twice mistake; the second is the one reported.
 */
export function parseRecipients(
  text: string,
  options: ImportOptions,
  fileName = '',
): ImportResult {
  const format = detectFormat(text, fileName);
  const issues: ImportIssue[] = [];

  if (new Blob([text]).size > MAX_IMPORT_BYTES) {
    return {
      format,
      recipients: [],
      issues: [
        {
          line: 0,
          code: 'tooLarge',
          params: { max: `${MAX_IMPORT_BYTES / 1024} KB` },
        },
      ],
      rowCount: 0,
    };
  }
  if (text.trim() === '') {
    return {
      format,
      recipients: [],
      issues: [{ line: 0, code: 'emptyFile' }],
      rowCount: 0,
    };
  }

  const rows =
    format === 'json' ? rowsFromJson(text, issues) : rowsFromCsv(text, issues);
  if (rows.length === 0 && issues.length === 0)
    issues.push({ line: 0, code: 'emptyFile' });
  if (rows.length > MAX_IMPORT_ROWS) {
    return {
      format,
      recipients: [],
      issues: [
        {
          line: 0,
          code: 'tooManyRows',
          params: { count: rows.length, max: MAX_IMPORT_ROWS },
        },
      ],
      rowCount: rows.length,
    };
  }

  const providers = new Map(
    options.providers.map((p) => [p.address.toUpperCase(), p]),
  );
  const recipients: ImportedRecipient[] = [];
  const seen = new Map<string, number>();
  for (const row of rows) {
    const recipient = validateRow(row, options, providers, issues);
    if (!recipient) continue;
    const identity = `${recipient.patient.toLowerCase()}|${recipient.key ?? ''}|${recipient.clinic}|${recipient.serviceCode}`;
    const first = seen.get(identity);
    if (first !== undefined) {
      issues.push({
        line: row.line,
        field: 'patient',
        code: 'duplicate',
        params: { line: first },
      });
      continue;
    }
    seen.set(identity, row.line);
    recipients.push(recipient);
  }

  issues.sort((a, b) => a.line - b.line);
  return { format, recipients, issues, rowCount: rows.length };
}

/** Total USDC, in base units, the batch will move into escrow. */
export function importTotal(recipients: readonly ImportedRecipient[]): bigint {
  return recipients.reduce((sum, r) => sum + r.amount, 0n);
}

/**
 * A starter file a funder can download and fill in. With a clinic it carries
 * one example row for that clinic's first service, so the file validates as
 * soon as the patient reference is replaced.
 */
export function recipientsTemplateCsv(example?: Provider | null): string {
  const header = 'patient,clinic,service,amount,expires_in_days';
  const service = example?.services.find((s) => s.active !== false);
  if (!example || !service) return `${header}\n`;
  return `${header}\nPATIENT-001,${example.address},${service.code},,${DEFAULT_IMPORT_EXPIRY_DAYS}\n`;
}
