import { describe, expect, it } from 'vitest';

import { MAX_REPORTS_PER_REQUEST, parseCspReports } from './csp-report';

const ADDRESS = `G${'A'.repeat(55)}`;

describe('parseCspReports', () => {
  it('reads a report-uri body', () => {
    expect(
      parseCspReports({
        'csp-report': {
          'document-uri': 'https://app.test/vouchers/42?contract=C1',
          'violated-directive': "img-src 'self'",
          'blocked-uri': 'https://evil.test/pixel.png?id=42',
          'source-file': 'https://app.test/_next/static/chunks/a1.js?x=1',
          'line-number': 7,
          disposition: 'enforce',
        },
      }),
    ).toEqual([
      {
        directive: 'img-src',
        blocked: 'https://evil.test',
        page: '/vouchers/[id]',
        source: 'https://app.test/_next/static/chunks/a1.js',
        line: 7,
        disposition: 'enforce',
      },
    ]);
  });

  it('reads Reporting API bodies and ignores other report types', () => {
    const reports = parseCspReports([
      { type: 'deprecation', body: { id: 'x' } },
      {
        type: 'csp-violation',
        body: {
          documentURL: `https://app.test/clinics/${ADDRESS}`,
          effectiveDirective: 'script-src-elem',
          blockedURL: 'inline',
          lineNumber: 3,
          disposition: 'report',
        },
      },
    ]);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      directive: 'script-src-elem',
      blocked: 'inline',
      page: '/clinics/[address]',
      disposition: 'report',
    });
  });

  it('keeps no ids, addresses, query strings, referrers or samples', () => {
    const output = JSON.stringify(
      parseCspReports([
        {
          type: 'csp-violation',
          body: {
            documentURL: `https://app.test/unknown/${ADDRESS}?secret=s3cret`,
            referrer: 'https://app.test/vouchers/42',
            sample: 'patient-one',
            effectiveDirective: 'connect-src',
            blockedURL: 'https://api.test/receipts?beneficiaryRef=abc',
            sourceFile: 'https://app.test/vouchers/42?secret=s3cret',
          },
        },
      ]),
    );
    for (const leaked of [
      ADDRESS,
      's3cret',
      'patient-one',
      'beneficiaryRef',
      '42',
    ]) {
      expect(output).not.toContain(leaked);
    }
    expect(output).toContain('"page":"unknown"');
  });

  it('drops malformed input instead of throwing or copying it', () => {
    expect(parseCspReports(null)).toEqual([]);
    expect(parseCspReports('text')).toEqual([]);
    expect(parseCspReports([null, 1, { type: 'csp-violation' }])).toEqual([]);
    expect(
      parseCspReports({ 'csp-report': { 'violated-directive': 'a\nb' } }),
    ).toEqual([]);
    expect(
      parseCspReports({
        'csp-report': {
          'violated-directive': 'img-src',
          'blocked-uri': 'free text\nfrom a stranger',
        },
      })[0],
    ).toMatchObject({ blocked: 'unknown', page: 'unknown', source: '' });
  });

  it('caps how many reports one request can carry', () => {
    const report = {
      type: 'csp-violation',
      body: { effectiveDirective: 'img-src' },
    };
    expect(parseCspReports(Array(500).fill(report))).toHaveLength(
      MAX_REPORTS_PER_REQUEST,
    );
  });
});
