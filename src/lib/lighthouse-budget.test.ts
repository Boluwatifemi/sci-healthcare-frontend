import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * Performance budgets (#567).
 *
 * `lighthouserc.json` is what CI enforces (`npx lhci autorun` fails on any
 * `error` assertion) and `lighthouse-budget.json` is the budget people read.
 * Two files can disagree without anyone noticing, and a budget nobody
 * enforces is a wish. These tests keep the two equal, keep every metric the
 * issue names (LCP, CLS, bundle size) an `error` rather than a `warn`, and
 * keep the thresholds from being quietly relaxed.
 */

function read<T>(name: string): T {
  return JSON.parse(
    readFileSync(fileURLToPath(new URL(`../../${name}`, import.meta.url)), 'utf8'),
  ) as T;
}

type Assertion = [string, { maxNumericValue?: number; minScore?: number }];
interface Rc {
  ci: {
    collect: { url: string[]; numberOfRuns: number };
    assert: { assertions: Record<string, Assertion> };
  };
}
interface Budget {
  path: string;
  timings: { metric: string; budget: number }[];
  resourceSizes: { resourceType: string; budget: number }[];
}

const rc = read<Rc>('lighthouserc.json');
const [budget] = read<Budget[]>('lighthouse-budget.json');
const assertions = rc.ci.assert.assertions;
const KIB = 1024;

function limit(name: string): number {
  const entry = assertions[name];
  expect(entry, `${name} must be asserted`).toBeDefined();
  expect(entry?.[0], `${name} must fail the build, not warn`).toBe('error');
  const max = entry?.[1].maxNumericValue;
  expect(max, `${name} needs a maxNumericValue`).toBeTypeOf('number');
  return max as number;
}

describe('lighthouse budgets', () => {
  it('fail the build on largest contentful paint, layout shift and bundle size', () => {
    limit('largest-contentful-paint');
    limit('cumulative-layout-shift');
    limit('resource-summary:script:size');
    limit('resource-summary:total:size');
  });

  it('enforce the budget file, to the byte', () => {
    expect(budget).toBeDefined();
    const lcp = budget?.timings.find((t) => t.metric === 'largest-contentful-paint');
    expect(limit('largest-contentful-paint')).toBe(lcp?.budget);
    const size = (type: string) =>
      budget?.resourceSizes.find((r) => r.resourceType === type)?.budget;
    expect(limit('resource-summary:script:size')).toBe((size('script') ?? 0) * KIB);
    expect(limit('resource-summary:total:size')).toBe((size('total') ?? 0) * KIB);
  });

  it('keep the thresholds at the values the web vitals call good', () => {
    // Google's "good" boundaries: LCP 2.5 s (we allow 3 s on a CI runner) and CLS 0.1.
    expect(limit('largest-contentful-paint')).toBeLessThanOrEqual(3000);
    expect(limit('cumulative-layout-shift')).toBeLessThanOrEqual(0.1);
    expect(limit('resource-summary:script:size')).toBeLessThanOrEqual(700 * KIB);
    expect(limit('resource-summary:total:size')).toBeLessThanOrEqual(1200 * KIB);
  });

  it('still require accessibility to hold', () => {
    const a11y = assertions['categories:accessibility'];
    expect(a11y?.[0]).toBe('error');
    expect(a11y?.[1].minScore).toBeGreaterThanOrEqual(0.9);
  });

  it('measure more than one page, several times, so one slow run does not decide', () => {
    expect(rc.ci.collect.url.length).toBeGreaterThanOrEqual(3);
    expect(rc.ci.collect.numberOfRuns).toBeGreaterThanOrEqual(3);
    for (const url of rc.ci.collect.url) expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\//);
  });

  it('are run by CI', () => {
    const ci = readFileSync(
      fileURLToPath(new URL('../../.github/workflows/ci.yml', import.meta.url)),
      'utf8',
    );
    expect(ci).toContain('lhci autorun');
  });
});
