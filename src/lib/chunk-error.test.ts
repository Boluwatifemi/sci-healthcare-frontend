import { describe, expect, it } from 'vitest';

import { isChunkLoadError } from './chunk-error';
import { humaniseError } from './errors';

describe('isChunkLoadError', () => {
  it.each([
    // webpack, Turbopack, Chromium, Firefox and Safari, in that order.
    Object.assign(new Error('x'), { name: 'ChunkLoadError' }),
    new Error('Failed to load chunk /_next/static/chunks/a.js from module 1'),
    new Error('Failed to fetch dynamically imported module: https://x/a.js'),
    new Error('error loading dynamically imported module: https://x/a.js'),
    new Error('Importing a module script failed.'),
    new Error('Loading chunk 12 failed.'),
  ])('recognises %s', (err) => {
    expect(isChunkLoadError(err)).toBe(true);
  });

  it.each([new Error('Failed to fetch'), 'Loading chunk 1 failed', null, {}])(
    'leaves %s alone',
    (err) => {
      expect(isChunkLoadError(err)).toBe(false);
    },
  );

  it('is explained without naming a file', () => {
    const text = humaniseError(
      new Error('Failed to load chunk /_next/static/chunks/a.js'),
    );
    expect(text).toMatch(/reload the page/);
    expect(text).not.toContain('_next');
  });
});
