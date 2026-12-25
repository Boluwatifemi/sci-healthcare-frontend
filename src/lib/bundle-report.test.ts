import { describe, expect, it } from 'vitest';

import {
  ownerOf,
  parseReport,
  DEFAULT_WARN,
  renderReport,
  summarise,
  warnLimits,
  // @ts-expect-error .mjs script without declaration file
} from '../../scripts/bundle-report.mjs';

/** The bundle report (#512): the arithmetic and the wording, on small input. */

describe('ownerOf', () => {
  it.each([
    ['./src/lib/errors.ts', 'src/lib/errors.ts'],
    ['./src/app/page.tsx + 3 modules (concatenated)', 'src/app/page.tsx'],
    ['./node_modules/leaflet/dist/leaflet.js', 'leaflet'],
    ['./node_modules/@stellar/stellar-sdk/lib/x.js', '@stellar/stellar-sdk'],
    // The innermost package wins, inside and outside a concatenated module.
    ['./node_modules/a/node_modules/@noble/hashes/sha2.js', '@noble/hashes'],
    ['./src/a.ts + 2 modules (concatenated)/node_modules/swr/index.js', 'swr'],
  ])('%s belongs to %s', (path, owner) => {
    expect(ownerOf(path)).toBe(owner);
  });
});

const CHUNKS = [
  {
    gzipSize: 100,
    isInitialByEntrypoint: { 'main-app': true },
    groups: [
      {
        path: './node_modules/next',
        groups: [
          { path: './node_modules/next/a.js', parsedSize: 200 },
          { path: './node_modules/next/b.js', parsedSize: 50 },
        ],
      },
    ],
  },
  {
    gzipSize: 30,
    isInitialByEntrypoint: { 'app/page': true, 'app/my/page': true },
    groups: [{ path: './src/lib/api.ts', parsedSize: 60 }],
  },
  {
    gzipSize: 7,
    isInitialByEntrypoint: { 'app/my/page': true, 'app/_not-found/page': true },
    groups: [{ path: './src/app/my/page.tsx', parsedSize: 10 }],
  },
  // Loaded on demand: in the total, in no page's first load.
  {
    gzipSize: 500,
    groups: [{ path: './node_modules/leaflet/l.js', parsedSize: 900 }],
  },
];

describe('summarise', () => {
  it('adds up packages, files and first loads', () => {
    expect(summarise(CHUNKS)).toEqual({
      total: 637,
      routes: { '/': 130, '/my': 137 },
      modules: {
        next: 250,
        'src/lib/api.ts': 60,
        'src/app/my/page.tsx': 10,
        leaflet: 900,
      },
    });
  });
});

describe('renderReport', () => {
  const base = {
    total: 100 * 1024,
    routes: { '/': 10 * 1024, '/my': 20 * 1024 },
    modules: { next: 50 * 1024, old: 4096, 'src/a.ts': 1000 },
  };

  it('names what drove a change, largest first', () => {
    const text: string = renderReport(
      {
        total: 110 * 1024,
        routes: { '/': 10 * 1024, '/my': 30 * 1024 },
        modules: { next: 50 * 1024, chartlib: 20480, 'src/a.ts': 1040 },
      },
      base,
    );
    expect(text).toContain('**+10.0 KiB** (+10.0%)');
    expect(text).toContain('| `chartlib` | new | 20.0 KiB | +20.0 KiB |');
    expect(text).toContain('| `old` | 4.0 KiB | removed | −4.0 KiB |');
    expect(text.indexOf('`chartlib`')).toBeLessThan(text.indexOf('`old`'));
    expect(text).toContain('| `/my` | 20.0 KiB | 30.0 KiB | +10.0 KiB |');
    // Unchanged pages and minifier noise stay out of the change tables.
    expect(text).not.toContain('| `/` |');
    expect(text).not.toContain('`src/a.ts` | 1.0 KiB | 1.0 KiB');
  });

  it('says when nothing changed', () => {
    const text = renderReport(base, base);
    expect(text).toContain('unchanged');
    expect(text).toContain('No package or file changed size.');
    expect(text).toContain('No page changed size.');
  });

  it('still describes the bundle without a base', () => {
    const text = renderReport(base, null);
    expect(text).toContain('could not be measured');
    expect(text).toContain('| `next` | 50.0 KiB |');
  });
});

describe('parseReport', () => {
  it('rejects anything that is not a report', () => {
    for (const text of ['', 'null', '[]', '{"total":"1"}', '{"total":-1}'])
      expect(parseReport(text)).toBeNull();
  });

  it('keeps only plausible names and sizes', () => {
    const modules = {
      'src/app/clinics/[address]/page.tsx': 5,
      '<b>': 1,
      x: -1,
      y: 'z',
    };
    expect(parseReport(JSON.stringify({ total: 1, modules }))).toEqual({
      total: 1,
      routes: {},
      modules: { 'src/app/clinics/[address]/page.tsx': 5 },
    });
  });
});

describe('the growth warning (#570)', () => {
  const base = { total: 1000 * 1024, routes: {}, modules: {} };
  const grown = (bytes: number) => ({ ...base, total: base.total + bytes });
  const WARNING = '> [!WARNING]';

  it('stays quiet below both thresholds', () => {
    // +9 KiB of 1000 KiB: under 10 KiB and under 5%.
    expect(renderReport(grown(9 * 1024), base)).not.toContain(WARNING);
  });

  it('warns at the absolute threshold, and says by how much', () => {
    const text: string = renderReport(grown(10 * 1024), base);
    expect(text).toContain(WARNING);
    expect(text).toContain('**+10.0 KiB**');
    expect(text).toContain('threshold of 10.0 KiB or 5%');
    // The warning comes before the numbers it is about.
    expect(text.indexOf(WARNING)).toBeLessThan(text.indexOf('What drove it'));
  });

  it('warns at the relative threshold even when the absolute one is not reached', () => {
    const small = { total: 100 * 1024, routes: {}, modules: {} };
    // +6 KiB of 100 KiB is 6%.
    const text: string = renderReport({ ...small, total: 106 * 1024 }, small);
    expect(text).toContain(WARNING);
    expect(text).toContain('(+6.0%)');
  });

  it('never warns about a decrease, no change or a missing base', () => {
    expect(renderReport(grown(-50 * 1024), base)).not.toContain(WARNING);
    expect(renderReport(base, base)).not.toContain(WARNING);
    expect(renderReport(grown(500 * 1024), null)).not.toContain(WARNING);
  });

  it('uses the limits it is given', () => {
    const strict = { bytes: 1024, percent: 100 };
    expect(renderReport(grown(2 * 1024), base, strict)).toContain(WARNING);
    const lax = { bytes: 10 ** 9, percent: 10 ** 6 };
    expect(renderReport(grown(500 * 1024), base, lax)).not.toContain(WARNING);
  });

  it('reads the limits from the environment and ignores nonsense', () => {
    expect(warnLimits({})).toEqual(DEFAULT_WARN);
    expect(
      warnLimits({ BUNDLE_WARN_KIB: '25', BUNDLE_WARN_PERCENT: '2.5' }),
    ).toEqual({ bytes: 25 * 1024, percent: 2.5 });
    for (const bad of ['', '0', '-3', 'abc', 'NaN', 'Infinity']) {
      expect(
        warnLimits({ BUNDLE_WARN_KIB: bad, BUNDLE_WARN_PERCENT: bad }),
      ).toEqual(DEFAULT_WARN);
    }
  });
});
