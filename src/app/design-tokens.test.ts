import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Keeps the colour table in docs/design-tokens.md true to globals.css (#514). */
const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

/** Colour tokens declared in the first block that starts with `selector`. */
function tokens(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  expect(start, `${selector} block`).toBeGreaterThanOrEqual(0);
  const block = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries(
    [...block.matchAll(/(--color-[a-z-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [
      m[1],
      m[2],
    ]),
  );
}

describe('design token reference', () => {
  it('lists every colour token with its light and dark value', () => {
    const css = read('src/app/globals.css');
    const light = { ...tokens(css, '@theme'), ...tokens(css, '\n:root') };
    const dark = tokens(css, ":root[data-theme='dark']");

    const rows = read('docs/design-tokens.md').matchAll(
      /^\| `(--color-[a-z-]+)`\s*\| `(#[0-9a-f]{6})`\s*\| `(#[0-9a-f]{6})`\s*\|/gm,
    );
    const documented = [...rows].map(([, name, l, d]) => [name, l, d]);
    const actual = Object.keys(light).map((name) => [
      name,
      light[name],
      dark[name],
    ]);
    expect(documented.sort()).toEqual(actual.sort());
  });
});
