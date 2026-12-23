import { expect, it } from 'vitest';

import { buildPdf } from './simple-pdf';

const decode = (bytes: Uint8Array) => String.fromCharCode(...bytes);

it('writes a PDF whose xref offsets point at each object', () => {
  const pdf = decode(buildPdf(['Care receipt', 'Voucher #7']));
  expect(pdf.startsWith('%PDF-1.4')).toBe(true);
  expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);

  const start = Number(/startxref\n(\d+)/.exec(pdf)![1]);
  expect(pdf.slice(start, start + 4)).toBe('xref');
  const entries = pdf.slice(start).match(/\d{10} 00000 n /g)!;
  expect(entries).toHaveLength(5);
  entries.forEach((entry, i) => {
    const at = Number(entry.slice(0, 10));
    expect(pdf.slice(at, at + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
  });
});

it('puts every line in the page content', () => {
  const pdf = decode(buildPdf(['Care receipt', 'Voucher #7']));
  expect(pdf).toContain('(Care receipt) Tj');
  expect(pdf).toContain('(Voucher #7) Tj');
});

it('escapes parentheses and backslashes and replaces non-Latin-1 text', () => {
  const pdf = decode(buildPdf(['a (b) \\ c', 'Ẹ̀kọ́']));
  expect(pdf).toContain('(a \\(b\\) \\\\ c) Tj');
  expect(pdf).not.toContain('Ẹ');
  expect(pdf).toContain('?');
});
