#!/usr/bin/env node
/**
 * What is in the bundle, and what changed (#512).
 *
 * `bundle:budget` (#344) says that a route grew; this says what made it grow.
 * It reads the JSON that @next/bundle-analyzer writes, adds it up per npm
 * package and per source file, and compares two builds.
 *
 *   npm run bundle:analyze                                  # build + JSON
 *   node scripts/bundle-report.mjs collect head.json        # condense it
 *   node scripts/bundle-report.mjs render head.json [base.json]
 *
 * The analyzer needs webpack, while the deployed build uses Turbopack, so the
 * totals here differ a little from the budget's. Compare the two sides of
 * this report with each other, and use the budget for absolute sizes.
 *
 * `parseReport` and `renderReport` also run in a workflow that can write to
 * pull requests (.github/scripts/bundle-comment.cjs), on a file a pull request
 * produced. Everything they read is therefore treated as untrusted text.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const ANALYZER_OUTPUT = '.next/analyze/client.json';

/** Rows per table: enough to see the cause, short enough to read. */
const ROWS = 10;
/** Smaller module changes are minifier noise (renamed variables). */
const NOISE_BYTES = 100;

/** Longest name shown, and the characters a path or package may contain. */
const NAME = /^[\w@./+\-[\]() ]{1,200}$/;
const MAX_ENTRIES = 5000;

/**
 * Who a module belongs to: the npm package, or the file for our own code.
 * Inside a concatenated module the path continues after "(concatenated)", and
 * a nested dependency belongs to the innermost package.
 */
export function ownerOf(path) {
  const own = path.split('(concatenated)/').at(-1).replace(/^\.\//, '');
  const parts = own.split('node_modules/');
  if (parts.length === 1) return own.replace(/ \+ \d+ modules.*$/, '');
  const [scope, name] = parts.at(-1).split('/');
  return scope.startsWith('@') ? `${scope}/${name}` : scope;
}

/** Adds every leaf module under `node` to `modules`, by owner. */
function addModules(node, modules) {
  const children = node.groups ?? [];
  if (children.length > 0) {
    for (const child of children) addModules(child, modules);
    return;
  }
  if (!node.path) return;
  const owner = ownerOf(node.path);
  modules[owner] = (modules[owner] ?? 0) + (node.parsedSize ?? 0);
}

/**
 * `app/clinics/[address]/page` -> `/clinics/[address]`, or null for anything a
 * visitor does not open on purpose: layouts, boundaries, Next's own pages.
 */
function routeOf(entry) {
  const match = /^app(\/(?!_).*)?\/page$/.exec(entry);
  return match ? (match[1] ?? '/') : null;
}

/**
 * Condenses the analyzer's report.
 *
 * `total` and `routes` are gzipped bytes, what a browser downloads. `modules`
 * are minified bytes, because compression works across a whole file and cannot
 * be split between its modules.
 */
export function summarise(chunks) {
  const modules = {};
  const entries = new Set();
  let total = 0;
  for (const chunk of chunks) {
    total += chunk.gzipSize;
    addModules(chunk, modules);
    for (const entry of Object.keys(chunk.isInitialByEntrypoint ?? {}))
      entries.add(entry);
  }

  const routes = {};
  for (const entry of entries) {
    const route = routeOf(entry);
    if (!route) continue;
    // Every page also loads the framework and the root layout.
    const loads = [entry, 'main-app', 'app/layout'];
    routes[route] = chunks
      .filter((chunk) =>
        loads.some((name) => chunk.isInitialByEntrypoint?.[name]),
      )
      .reduce((sum, chunk) => sum + chunk.gzipSize, 0);
  }
  return { total, routes, modules };
}

/** Keeps plausible names with finite, non-negative sizes; drops the rest. */
function cleanSizes(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value)
      .slice(0, MAX_ENTRIES)
      .filter(([name, size]) => NAME.test(name) && isSize(size)),
  );
}

function isSize(value) {
  return Number.isFinite(value) && value >= 0;
}

/** Reads one condensed report from untrusted JSON, or null if unusable. */
export function parseReport(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!value || !isSize(value.total)) return null;
  return {
    total: value.total,
    routes: cleanSizes(value.routes),
    modules: cleanSizes(value.modules),
  };
}

/**
 * When a pull request grows the bundle by this much the comment opens with a
 * warning (#570). Either limit trips it: the absolute one catches a big new
 * dependency, the relative one a steady creep. Override with the
 * BUNDLE_WARN_KIB and BUNDLE_WARN_PERCENT environment variables (set them on
 * the comment workflow); anything that is not a positive number is ignored.
 */
export const DEFAULT_WARN = { bytes: 10 * 1024, percent: 5 };

export function warnLimits(env = {}) {
  const positive = (text) => {
    const n = Number(text);
    return text !== undefined && text !== '' && Number.isFinite(n) && n > 0
      ? n
      : null;
  };
  const kibLimit = positive(env.BUNDLE_WARN_KIB);
  return {
    bytes: kibLimit === null ? DEFAULT_WARN.bytes : kibLimit * 1024,
    percent: positive(env.BUNDLE_WARN_PERCENT) ?? DEFAULT_WARN.percent,
  };
}

const kib = (bytes) => `${(bytes / 1024).toFixed(1)} KiB`;
const signed = (bytes) =>
  bytes === 0 ? '0' : `${bytes > 0 ? '+' : '−'}${kib(Math.abs(bytes))}`;

/** Every name in either side with its change, largest change first. */
function changes(head, base, minimum) {
  return [...new Set([...Object.keys(head), ...Object.keys(base)])]
    .map((name) => ({
      name,
      before: base[name],
      now: head[name],
      delta: (head[name] ?? 0) - (base[name] ?? 0),
    }))
    .filter((row) => Math.abs(row.delta) >= minimum)
    .sort(
      (a, b) =>
        Math.abs(b.delta) - Math.abs(a.delta) || a.name.localeCompare(b.name),
    );
}

function changeTable(title, rows) {
  const shown = rows.slice(0, ROWS).map(({ name, before, now, delta }) => {
    const was = before === undefined ? 'new' : kib(before);
    const is = now === undefined ? 'removed' : kib(now);
    return `| \`${name}\` | ${was} | ${is} | ${signed(delta)} |`;
  });
  const rest = rows.length - shown.length;
  return [
    `| ${title} | Before | Now | Change |`,
    '| --- | ---: | ---: | ---: |',
    ...shown,
    ...(rest > 0
      ? ['', `…and ${rest} smaller change${rest > 1 ? 's' : ''}.`]
      : []),
  ];
}

/** The report as Markdown. Without `base` it only describes the bundle. */
export function renderReport(head, base, limits = warnLimits(process.env)) {
  const lines = ['### Bundle report', ''];

  if (base) {
    const delta = head.total - base.total;
    const percent = base.total > 0 ? (delta / base.total) * 100 : 0;
    if (delta > 0 && (delta >= limits.bytes || percent >= limits.percent)) {
      lines.push(
        '> [!WARNING]',
        `> Client JavaScript grew by **${signed(delta)}** (+${percent.toFixed(1)}%), ` +
          `at or over the warning threshold of ${kib(limits.bytes)} or ${limits.percent}%. ` +
          'Check "What drove it" below; if the growth is intended, say why in the pull request.',
        '',
      );
    }
    lines.push(
      `All client JavaScript: **${kib(head.total)}** gzipped, ` +
        (delta === 0
          ? 'unchanged.'
          : `**${signed(delta)}** (${percent > 0 ? '+' : '−'}${Math.abs(percent).toFixed(1)}%).`),
      '',
    );

    const modules = changes(head.modules, base.modules, NOISE_BYTES);
    lines.push('**What drove it** (minified)', '');
    lines.push(
      ...(modules.length > 0
        ? changeTable('Package or file', modules)
        : ['No package or file changed size.']),
      '',
    );

    const routes = changes(head.routes, base.routes, NOISE_BYTES);
    lines.push('**First load per page** (gzipped)', '');
    lines.push(
      ...(routes.length > 0
        ? changeTable('Page', routes)
        : ['No page changed size.']),
      '',
    );
  } else {
    lines.push(
      `All client JavaScript: **${kib(head.total)}** gzipped.`,
      '',
      'The target branch could not be measured, so there is nothing to compare with.',
      '',
    );
  }

  const largest = Object.entries(head.modules)
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .slice(0, ROWS);
  lines.push(
    '<details><summary>Largest packages and files</summary>',
    '',
    '| Package or file | Minified |',
    '| --- | ---: |',
    ...largest.map(([name, size]) => `| \`${name}\` | ${kib(size)} |`),
    '',
    '</details>',
    '',
    '<sub>Measured on a webpack build, which the analyzer needs; the deployed ' +
      'build differs slightly. `npm run bundle:budget` holds the limits.</sub>',
  );
  return lines.join('\n');
}

function main([command, ...files]) {
  if (command === 'collect' && files.length === 1) {
    const chunks = JSON.parse(readFileSync(ANALYZER_OUTPUT, 'utf8'));
    writeFileSync(files[0], JSON.stringify(summarise(chunks)));
    return;
  }
  if (command === 'render' && files.length >= 1) {
    const [head, base] = files.map((file) => {
      try {
        return parseReport(readFileSync(file, 'utf8'));
      } catch {
        return null; // No base report; `renderReport` says so.
      }
    });
    if (head) {
      console.log(renderReport(head, base));
      return;
    }
    console.error(`${files[0]} is not a report. Run \`collect\` first.`);
    process.exit(1);
  }
  console.error(
    'Usage: bundle-report.mjs collect <out> | render <head> [base]',
  );
  process.exit(2);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main(process.argv.slice(2));
