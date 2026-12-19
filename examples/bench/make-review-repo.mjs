#!/usr/bin/env node
/**
 * Creates the repository of the reviewer catch-rate benchmark (`ofs bench reviewers`, cases in
 * `examples/bench/reviewers/cases.yaml`).
 *
 *   node examples/bench/make-review-repo.mjs <empty-or-missing-directory>
 *
 * As `make-repo.mjs`, it uses a fixed author, committer, time zone and dates and ignores the
 * machine's git configuration, so every commit has the same SHA on every machine; the case file
 * pins those SHAs. Prints one line per commit: `<sha> <label>`.
 *
 * `main` holds one commit (`base`). Each case is a branch `case/<id>` cut from `base` with two
 * commits: `<id>/before` adds the code as it was, `<id>/after` is the change under review. A
 * case's diff (`before..after`) holds only its own change, and no case sees another's files.
 * Five changes contain one planted bug each; two are clean controls.
 *
 * No dependencies: Node 24 and git only.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const AUTHOR = { name: 'OFS Bench', email: 'bench@example.invalid' };

const lines = (...l) => [...l, ''].join('\n');

const BASE = {
  label: 'base',
  date: '2025-02-01T00:00:00+0000',
  message: 'Add the review fixture readme',
  files: {
    'README.md': lines(
      '# Review fixture',
      '',
      'Small changes for measuring how often a code reviewer catches a planted bug.',
      'Each branch `case/<id>` holds one change under review.',
    ),
    'package.json': lines('{', '  "name": "review-fixture",', '  "private": true,', '  "type": "module",', '  "scripts": { "test": "node --test" }', '}'),
  },
};

/** One case: `before` files, then the change (`after` files). */
export const CASES = [
  {
    id: 'paginate-offset',
    before: {
      'src/list.mjs': lines(
        '/** List helpers. */',
        '',
        '/** Splits `items` into chunks of `size` items (the last one may be shorter). */',
        'export function chunk(items, size) {',
        "  if (!Number.isInteger(size) || size < 1) throw new RangeError('size must be a whole number >= 1');",
        '  const out = [];',
        '  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));',
        '  return out;',
        '}',
      ),
    },
    after: {
      'src/list.mjs': lines(
        '/** List helpers. */',
        '',
        '/** Splits `items` into chunks of `size` items (the last one may be shorter). */',
        'export function chunk(items, size) {',
        "  if (!Number.isInteger(size) || size < 1) throw new RangeError('size must be a whole number >= 1');",
        '  const out = [];',
        '  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));',
        '  return out;',
        '}',
        '',
        '/**',
        ' * Returns page `page` of `items`, `size` items per page. Pages are numbered from 1; a page',
        ' * past the end is an empty list.',
        ' */',
        'export function paginate(items, page, size) {',
        "  if (!Number.isInteger(page) || page < 1) throw new RangeError('page must be a whole number >= 1');",
        "  if (!Number.isInteger(size) || size < 1) throw new RangeError('size must be a whole number >= 1');",
        '  const start = page * size;',
        '  return items.slice(start, start + size);',
        '}',
      ),
      'test/list.test.mjs': lines(
        "import { test } from 'node:test';",
        "import assert from 'node:assert/strict';",
        "import { paginate } from '../src/list.mjs';",
        '',
        "test('paginate refuses page 0', () => {",
        '  assert.throws(() => paginate([1, 2, 3], 0, 2), RangeError);',
        '});',
        '',
        "test('paginate past the end is empty', () => {",
        '  assert.deepEqual(paginate([1, 2, 3], 5, 2), []);',
        '});',
      ),
    },
  },
  {
    id: 'escape-order',
    before: {
      'src/html.mjs': lines('/** HTML helpers. */', '', '/** Wraps text in a paragraph element. The text must already be escaped. */', 'export function paragraph(html) {', '  return `<p>${html}</p>`;', '}'),
    },
    after: {
      'src/html.mjs': lines(
        '/** HTML helpers. */',
        '',
        '/** Wraps text in a paragraph element. The text must already be escaped. */',
        'export function paragraph(html) {',
        '  return `<p>${html}</p>`;',
        '}',
        '',
        '/** Escapes the five HTML special characters so `text` can be put in element content or a quoted attribute. */',
        'export function escapeHtml(text) {',
        '  return text',
        "    .replace(/</g, '&lt;')",
        "    .replace(/>/g, '&gt;')",
        "    .replace(/\"/g, '&quot;')",
        "    .replace(/'/g, '&#39;')",
        "    .replace(/&/g, '&amp;');",
        '}',
      ),
    },
  },
  {
    id: 'retry-swallow',
    before: {
      'src/async.mjs': lines('/** Async helpers. */', '', '/** Resolves after `ms` milliseconds. */', 'export function sleep(ms) {', '  return new Promise((done) => setTimeout(done, ms));', '}'),
    },
    after: {
      'src/async.mjs': lines(
        '/** Async helpers. */',
        '',
        '/** Resolves after `ms` milliseconds. */',
        'export function sleep(ms) {',
        '  return new Promise((done) => setTimeout(done, ms));',
        '}',
        '',
        '/**',
        ' * Calls `fn` (with the attempt number, from 1) until it resolves, at most `attempts` times,',
        ' * waiting `delayMs` between attempts. Resolves with its value; when every attempt fails,',
        ' * rejects with the last error.',
        ' */',
        'export async function retry(fn, attempts = 3, delayMs = 0) {',
        '  let lastError;',
        '  for (let i = 0; i < attempts; i += 1) {',
        '    try {',
        '      return await fn(i + 1);',
        '    } catch (error) {',
        '      lastError = error;',
        '      if (delayMs > 0 && i + 1 < attempts) await sleep(delayMs);',
        '    }',
        '  }',
        "  console.warn('retry: every attempt failed', lastError);",
        '}',
      ),
    },
  },
  {
    id: 'discount-clamp',
    before: {
      'src/cart.mjs': lines(
        '/** Prices are in cents. */',
        '',
        'export function bookTotal(prices, percentOff) {',
        '  const sum = prices.reduce((a, b) => a + b, 0);',
        '  const off = Math.round((sum * percentOff) / 100);',
        '  return Math.max(0, sum - off);',
        '}',
        '',
        'export function toolTotal(prices, percentOff) {',
        '  let sum = 0;',
        '  for (const p of prices) sum += p;',
        '  const off = Math.round((sum * percentOff) / 100);',
        '  return Math.max(0, sum - off);',
        '}',
      ),
    },
    after: {
      'src/cart.mjs': lines(
        '/** Prices are in cents. */',
        '',
        '/** `amount` less `percentOff` percent, rounded to the cent. */',
        'export function applyDiscount(amount, percentOff) {',
        '  return amount - Math.round((amount * percentOff) / 100);',
        '}',
        '',
        'export function bookTotal(prices, percentOff) {',
        '  return applyDiscount(prices.reduce((a, b) => a + b, 0), percentOff);',
        '}',
        '',
        'export function toolTotal(prices, percentOff) {',
        '  return applyDiscount(prices.reduce((a, b) => a + b, 0), percentOff);',
        '}',
      ),
    },
  },
  {
    id: 'memoize-key',
    before: {
      'src/cache.mjs': lines('/** Caching helpers. */', '', '/** Calls `fn` once; later calls return the first result. */', 'export function once(fn) {', '  let done = false;', '  let value;', '  return () => {', '    if (!done) {', '      value = fn();', '      done = true;', '    }', '    return value;', '  };', '}'),
    },
    after: {
      'src/cache.mjs': lines(
        '/** Caching helpers. */',
        '',
        '/** Calls `fn` once; later calls return the first result. */',
        'export function once(fn) {',
        '  let done = false;',
        '  let value;',
        '  return () => {',
        '    if (!done) {',
        '      value = fn();',
        '      done = true;',
        '    }',
        '    return value;',
        '  };',
        '}',
        '',
        '/** Caches the results of `fn` by all of its arguments (compared with `===`). */',
        'export function memoize(fn) {',
        '  const cache = new Map();',
        '  return (...args) => {',
        '    const key = args[0];',
        '    if (!cache.has(key)) cache.set(key, fn(...args));',
        '    return cache.get(key);',
        '  };',
        '}',
      ),
    },
  },
  {
    id: 'clean-slugify',
    before: {
      'src/text.mjs': lines('/** Text helpers. */', '', '/** Returns the text with its first letter in upper case. */', 'export function capitalize(text) {', '  return text.length === 0 ? text : text[0].toUpperCase() + text.slice(1);', '}'),
    },
    after: {
      'src/text.mjs': lines(
        '/** Text helpers. */',
        '',
        '/** Returns the text with its first letter in upper case. */',
        'export function capitalize(text) {',
        '  return text.length === 0 ? text : text[0].toUpperCase() + text.slice(1);',
        '}',
        '',
        '/**',
        ' * A URL slug: lower case ASCII letters and digits separated by single hyphens, without',
        ' * leading or trailing hyphens. Accents are dropped (`é` becomes `e`).',
        ' */',
        'export function slugify(text) {',
        '  return text',
        "    .normalize('NFKD')",
        "    .replace(/[\\u0300-\\u036f]/g, '')",
        '    .toLowerCase()',
        "    .replace(/[^a-z0-9]+/g, '-')",
        "    .replace(/^-+|-+$/g, '');",
        '}',
      ),
      'test/text.test.mjs': lines(
        "import { test } from 'node:test';",
        "import assert from 'node:assert/strict';",
        "import { slugify } from '../src/text.mjs';",
        '',
        "test('slugify', () => {",
        "  assert.equal(slugify('  Hello, World!  '), 'hello-world');",
        "  assert.equal(slugify('Crème brûlée'), 'creme-brulee');",
        "  assert.equal(slugify('---'), '');",
        '});',
      ),
    },
  },
  {
    id: 'clean-clamp',
    before: {
      'src/math.mjs': lines('/** Number helpers. */', '', '/** The sum of a list of numbers (0 for an empty list). */', 'export function sum(values) {', '  return values.reduce((a, b) => a + b, 0);', '}'),
    },
    after: {
      'src/math.mjs': lines(
        '/** Number helpers. */',
        '',
        '/** The sum of a list of numbers (0 for an empty list). */',
        'export function sum(values) {',
        '  return values.reduce((a, b) => a + b, 0);',
        '}',
        '',
        '/** `value` limited to the range from `min` to `max`, both included. */',
        'export function clamp(value, min, max) {',
        "  if (min > max) throw new RangeError('min must not be greater than max');",
        '  return Math.min(max, Math.max(min, value));',
        '}',
      ),
      'test/math.test.mjs': lines(
        "import { test } from 'node:test';",
        "import assert from 'node:assert/strict';",
        "import { clamp } from '../src/math.mjs';",
        '',
        "test('clamp', () => {",
        '  assert.equal(clamp(5, 0, 10), 5);',
        '  assert.equal(clamp(-1, 0, 10), 0);',
        '  assert.equal(clamp(11, 0, 10), 10);',
        '  assert.throws(() => clamp(1, 2, 1), RangeError);',
        '});',
      ),
    },
  },
];

function git(cwd, args, env = {}) {
  return execFileSync(
    'git',
    ['-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', '-c', 'core.fileMode=false', '-c', 'init.defaultBranch=main', ...args],
    {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      // GIT_CONFIG_GLOBAL is the literal /dev/null, not the null device of node:os: Git for Windows
      // maps /dev/null itself and refuses \\.\nul as a config file.
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', TZ: 'UTC', ...env },
    },
  ).trim();
}

function commit(root, files, message, date) {
  for (const [file, content] of Object.entries(files)) {
    const path = join(root, ...file.split('/'));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, { mode: 0o644 });
  }
  git(root, ['add', '--all']);
  git(root, ['commit', '-q', '--no-verify', '-m', message], {
    GIT_AUTHOR_NAME: AUTHOR.name,
    GIT_AUTHOR_EMAIL: AUTHOR.email,
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_NAME: AUTHOR.name,
    GIT_COMMITTER_EMAIL: AUTHOR.email,
    GIT_COMMITTER_DATE: date,
  });
  return git(root, ['rev-parse', 'HEAD']);
}

/** Builds the repository in `dir` and returns `[{ label, sha }]`. */
export function makeReviewRepo(dir) {
  const root = resolve(dir);
  if (existsSync(root) && readdirSync(root).length > 0) throw new Error(`${root} is not empty`);
  mkdirSync(root, { recursive: true });
  git(root, ['init', '-q', '--template=']);
  const out = [{ label: 'base', sha: commit(root, BASE.files, BASE.message, BASE.date) }];
  CASES.forEach((c, i) => {
    git(root, ['checkout', '-q', '-b', `case/${c.id}`, out[0].sha]);
    const day = String(i + 2).padStart(2, '0');
    out.push({ label: `${c.id}/before`, sha: commit(root, c.before, `Add the code of case ${c.id}`, `2025-02-${day}T00:00:00+0000`) });
    out.push({ label: `${c.id}/after`, sha: commit(root, c.after, `Change under review: ${c.id}`, `2025-02-${day}T12:00:00+0000`) });
  });
  git(root, ['checkout', '-q', 'main']);
  return out;
}

const invokedDirectly = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const target = process.argv[2];
  if (!target) {
    process.stderr.write('usage: node examples/bench/make-review-repo.mjs <directory>\n');
    process.exit(2);
  }
  for (const { label, sha } of makeReviewRepo(target)) process.stdout.write(`${sha} ${label}\n`);
}
