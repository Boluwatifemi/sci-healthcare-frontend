import { describe, expect, it } from 'vitest';

import type { Provider } from './api';
import {
  detectFormat,
  importTotal,
  MAX_IMPORT_ROWS,
  parseCsv,
  parseRecipients,
  recipientsTemplateCsv,
} from './recipient-import';

const CLINIC = 'G' + 'A'.repeat(55);
const OTHER = 'G' + 'B'.repeat(55);
const SUSPENDED = 'G' + 'C'.repeat(55);
const NOW = Date.UTC(2026, 5, 15, 12, 0, 0);
const NOW_SEC = Math.floor(NOW / 1000);
const DAY = 86_400;
const KEY = 'k'.repeat(32);

function provider(
  address: string,
  overrides: Partial<Provider> = {},
): Provider {
  return {
    address,
    name: `Clinic ${address.slice(1, 2)}`,
    country: 'NG',
    status: 'Active',
    registeredAt: '2026-01-01T00:00:00Z',
    services: [
      { code: 1, label: 'Consult', price: '50000000', priceDisplay: '5.00' },
      {
        code: 2,
        label: 'Retired',
        price: '10000000',
        priceDisplay: '1.00',
        active: false,
      },
    ],
    ...overrides,
  };
}

const providers = [
  provider(CLINIC),
  provider(OTHER),
  provider(SUSPENDED, { status: 'Suspended' }),
];

const options = { providers, hasBatchKey: true, nowMs: NOW };

describe('parseCsv', () => {
  it('handles quotes, doubled quotes and newlines inside a field', () => {
    const { records, unclosedAt } = parseCsv(
      'a,b\n"x, y","he said ""hi""\nthere"\nz,w',
    );
    expect(unclosedAt).toBeNull();
    expect(records.map((r) => r.cells)).toEqual([
      ['a', 'b'],
      ['x, y', 'he said "hi"\nthere'],
      ['z', 'w'],
    ]);
    // The third record starts on line 4, after the embedded newline.
    expect(records.map((r) => r.line)).toEqual([1, 2, 4]);
  });

  it('reads CRLF files and semicolon or tab separated exports', () => {
    expect(parseCsv('a;b\r\n1;2,5\r\n').records.map((r) => r.cells)).toEqual([
      ['a', 'b'],
      ['1', '2,5'],
    ]);
    expect(parseCsv('a\tb\n1\t2').records.map((r) => r.cells)).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('reports the line of an unterminated quote', () => {
    expect(parseCsv('a,b\n1,"open\n2,3').unclosedAt).toBe(2);
  });
});

describe('detectFormat', () => {
  it('prefers the file extension, then sniffs the content', () => {
    expect(detectFormat('[]', 'list.csv')).toBe('csv');
    expect(detectFormat('patient', 'list.json')).toBe('json');
    expect(detectFormat('  [{"patient":"a"}]')).toBe('json');
    expect(detectFormat('patient,clinic')).toBe('csv');
  });
});

describe('parseRecipients', () => {
  it('turns a well-formed CSV into a reviewable batch', () => {
    const csv = [
      'Patient,Clinic,Service Code,Amount,Expires On',
      `p-1,${CLINIC},1,,2026-07-01`,
      `p-2,${OTHER.toLowerCase()},1,7.5,`,
    ].join('\n');
    const result = parseRecipients(csv, options);

    expect(result.issues).toEqual([]);
    expect(result.format).toBe('csv');
    expect(result.rowCount).toBe(2);
    expect(result.recipients).toEqual([
      {
        line: 2,
        patient: 'p-1',
        key: null,
        clinic: CLINIC,
        clinicName: 'Clinic A',
        serviceCode: 1,
        serviceLabel: 'Consult',
        amount: 50_000_000n,
        expiresAt: Date.UTC(2026, 6, 1, 23, 59, 59) / 1000,
      },
      expect.objectContaining({
        line: 3,
        clinic: OTHER,
        amount: 75_000_000n,
        // No expiry given: the default 30-day window.
        expiresAt: NOW_SEC + 30 * DAY,
      }),
    ]);
    expect(importTotal(result.recipients)).toBe(125_000_000n);
  });

  it('never reads a decimal comma as a thousands separator', () => {
    const amounts = (text: string) => {
      const { recipients, issues } = parseRecipients(text, options);
      return issues.length > 0
        ? issues.map((i) => i.code)
        : recipients.map((r) => r.amount);
    };
    const comma = 'patient,clinic,service,amount\n';
    const semicolon = 'patient;clinic;service;amount\n';
    expect(amounts(`${comma}p,${CLINIC},1,"1,250.50"`)).toEqual([
      12_505_000_000n,
    ]);
    expect(amounts(`${comma}p,${CLINIC},1,"10,50"`)).toEqual(['invalidAmount']);
    expect(amounts(`${semicolon}p;${CLINIC};1;10,50`)).toEqual([105_000_000n]);
    expect(amounts(`${semicolon}p;${CLINIC};1;1.250,50`)).toEqual([
      'invalidAmount',
    ]);
  });

  it('accepts JSON as a list or as { recipients }, with camelCase names', () => {
    const items = [
      {
        patientRef: 'p-1',
        clinic: CLINIC,
        serviceCode: 1,
        expiresInDays: 14,
        key: KEY,
      },
    ];
    for (const text of [
      JSON.stringify(items),
      JSON.stringify({ recipients: items }),
    ]) {
      const result = parseRecipients(text, options);
      expect(result.format).toBe('json');
      expect(result.issues).toEqual([]);
      expect(result.recipients[0]).toMatchObject({
        line: 1,
        patient: 'p-1',
        key: KEY,
        serviceCode: 1,
        expiresAt: NOW_SEC + 14 * DAY,
      });
    }
  });

  it('reports every malformed row with its line and field, and keeps the good ones', () => {
    const csv = [
      'patient,clinic,service,amount,expires_on,expires_in_days,key',
      `,${CLINIC},1,,,,`, // 2: missing patient
      `p,not-an-address,1,,,,`, // 3: invalid clinic
      `p,G${'D'.repeat(55)},1,,,,`, // 4: unknown clinic
      `p,${SUSPENDED},1,,,,`, // 5: suspended clinic
      `p,${CLINIC},x,,,,`, // 6: invalid service code
      `p,${CLINIC},9,,,,`, // 7: unlisted service
      `p,${CLINIC},2,,,,`, // 8: inactive service
      `p,${CLINIC},1,abc,,,`, // 9: invalid amount
      `p,${CLINIC},1,1.12345678,,,`, // 10: too many decimals
      `p,${CLINIC},1,4,,,`, // 11: below listed price
      `p,${CLINIC},1,,2026-02-30,,`, // 12: not a real date
      `p,${CLINIC},1,,2026-01-01,,`, // 13: in the past
      `p,${CLINIC},1,,,0,`, // 14: invalid days
      `p,${CLINIC},1,,2026-07-01,5,`, // 15: both expiries
      `p,${CLINIC},1,,,,short`, // 16: short key
      `ok,${CLINIC},1,,,,`, // 17: valid
      `OK,${CLINIC},1,,,,`, // 18: duplicate of 17 (case-insensitive)
    ].join('\n');

    const result = parseRecipients(csv, options);
    expect(result.recipients.map((r) => r.line)).toEqual([17]);
    expect(result.issues.map((i) => [i.line, i.field, i.code])).toEqual([
      [2, 'patient', 'missingValue'],
      [3, 'clinic', 'invalidClinic'],
      [4, 'clinic', 'unknownClinic'],
      [5, 'clinic', 'inactiveClinic'],
      [6, 'service', 'invalidService'],
      [7, 'service', 'unknownService'],
      [8, 'service', 'inactiveService'],
      [9, 'amount', 'invalidAmount'],
      [10, 'amount', 'tooManyDecimals'],
      [11, 'amount', 'belowPrice'],
      [12, 'expiresOn', 'invalidDate'],
      [13, 'expiresOn', 'pastDate'],
      [14, 'expiresInDays', 'invalidDays'],
      [15, 'expiresOn', 'bothExpiries'],
      [16, 'key', 'shortKey'],
      [18, 'patient', 'duplicate'],
    ]);
    expect(result.issues.at(-1)?.params).toEqual({ line: 17 });
  });

  it('names the required columns a header is missing', () => {
    const result = parseRecipients('name,amount\nx,1', options);
    expect(result.recipients).toEqual([]);
    expect(result.issues).toEqual([
      {
        line: 1,
        field: 'patient',
        code: 'missingColumn',
        params: { column: 'patient' },
      },
      {
        line: 1,
        field: 'clinic',
        code: 'missingColumn',
        params: { column: 'clinic' },
      },
      {
        line: 1,
        field: 'service',
        code: 'missingColumn',
        params: { column: 'service' },
      },
    ]);
  });

  it('requires a key for every row when no batch key is given', () => {
    const csv = `patient,clinic,service,key\na,${CLINIC},1,\nb,${CLINIC},1,${KEY}`;
    const result = parseRecipients(csv, { ...options, hasBatchKey: false });
    expect(result.issues.map((i) => [i.line, i.code])).toEqual([[2, 'noKey']]);
    expect(result.recipients.map((r) => r.patient)).toEqual(['b']);
  });

  it('rejects whole-file problems clearly', () => {
    expect(parseRecipients('   ', options).issues[0]?.code).toBe('emptyFile');
    expect(
      parseRecipients('patient,clinic,service\n', options).issues[0]?.code,
    ).toBe('emptyFile');
    expect(parseRecipients('{oops', options, 'x.json').issues[0]?.code).toBe(
      'unreadableJson',
    );
    expect(parseRecipients('{"a":1}', options).issues[0]?.code).toBe(
      'notAList',
    );
    expect(parseRecipients('[1]', options).issues[0]).toEqual({
      line: 1,
      code: 'notAnObject',
    });
    expect(parseRecipients('a,b\n1,"x', options).issues[0]?.code).toBe(
      'unclosedQuote',
    );

    const rows = Array.from(
      { length: MAX_IMPORT_ROWS + 1 },
      (_, i) => `p${i},${CLINIC},1`,
    );
    const tooMany = parseRecipients(
      ['patient,clinic,service', ...rows].join('\n'),
      options,
    );
    expect(tooMany.recipients).toEqual([]);
    expect(tooMany.issues[0]).toMatchObject({ code: 'tooManyRows' });

    const huge = parseRecipients('x'.repeat(600 * 1024), options);
    expect(huge.issues[0]?.code).toBe('tooLarge');
  });

  it('skips blank lines without counting them as rows', () => {
    const csv = `patient,clinic,service\n\na,${CLINIC},1\n\n`;
    const result = parseRecipients(csv, options);
    expect(result.rowCount).toBe(1);
    expect(result.recipients[0]?.line).toBe(3);
  });
});

describe('recipientsTemplateCsv', () => {
  it('produces a file that validates once filled in', () => {
    const template = recipientsTemplateCsv(providers[0]);
    expect(template).toContain(CLINIC);
    const result = parseRecipients(template, options);
    expect(result.issues).toEqual([]);
    expect(result.recipients).toHaveLength(1);
  });

  it('is just the header without an example clinic', () => {
    expect(recipientsTemplateCsv(null)).toBe(
      'patient,clinic,service,amount,expires_in_days\n',
    );
  });
});
