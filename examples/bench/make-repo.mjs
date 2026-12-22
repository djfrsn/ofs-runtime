#!/usr/bin/env node
/**
 * Creates the benchmark fixture repository used by `examples/bench/factory`.
 *
 *   node examples/bench/make-repo.mjs <empty-or-missing-directory>
 *
 * The repository is built with a fixed author, committer, time zone and dates, and without
 * the machine's git configuration, so every commit has the same SHA on every machine. The
 * suite's task files pin those SHAs. Prints one line per commit: `<sha> <label>`.
 *
 * Each task lives in its own folder and is independent of the others:
 *   tasks/fix-median/        a bug and a failing `node --test` test
 *   tasks/add-word-count/    a missing function described by a failing test
 *   tasks/extract-discount/  a small refactor guarded by passing tests
 *
 * No dependencies: Node 24 and git only.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const AUTHOR = { name: 'OFS Bench', email: 'bench@example.invalid' };

/** The commits, oldest first. Each `files` map is written, then committed. */
export const COMMITS = [
  {
    label: 'base',
    date: '2025-01-01T00:00:00+0000',
    message: 'Add the benchmark fixture readme',
    files: {
      'README.md': [
        '# Benchmark fixture',
        '',
        'Small, independent exercises for comparing agent configurations.',
        'Each folder under `tasks/` holds one exercise and its tests.',
        'Run a test with `node --test tasks/<name>/<file>.test.mjs`.',
        '',
      ].join('\n'),
    },
  },
  {
    label: 'fix-median',
    date: '2025-01-02T00:00:00+0000',
    message: 'Add the median exercise',
    files: {
      'tasks/fix-median/median.mjs': [
        '/**',
        ' * Returns the median of a list of numbers: the middle value of the sorted list, or the',
        ' * mean of the two middle values when the list has an even length.',
        ' */',
        'export function median(values) {',
        "  if (values.length === 0) throw new RangeError('median of an empty list');",
        '  const sorted = [...values].sort((a, b) => a - b);',
        '  const middle = Math.floor(sorted.length / 2);',
        '  return sorted[middle];',
        '}',
        '',
      ].join('\n'),
      'tasks/fix-median/median.test.mjs': [
        "import { test } from 'node:test';",
        "import assert from 'node:assert/strict';",
        "import { median } from './median.mjs';",
        '',
        "test('odd length: the middle value', () => {",
        '  assert.equal(median([7, 1, 3]), 3);',
        '});',
        '',
        "test('even length: the mean of the two middle values', () => {",
        '  assert.equal(median([4, 1, 3, 2]), 2.5);',
        '});',
        '',
        "test('does not reorder the input', () => {",
        '  const input = [3, 1, 2];',
        '  median(input);',
        '  assert.deepEqual(input, [3, 1, 2]);',
        '});',
        '',
      ].join('\n'),
    },
  },
  {
    label: 'add-word-count',
    date: '2025-01-03T00:00:00+0000',
    message: 'Add the word count exercise',
    files: {
      'tasks/add-word-count/text.mjs': [
        '/** Text helpers. */',
        '',
        '/** Returns the text with its first letter in upper case. */',
        'export function capitalize(text) {',
        '  return text.length === 0 ? text : text[0].toUpperCase() + text.slice(1);',
        '}',
        '',
      ].join('\n'),
      'tasks/add-word-count/text.test.mjs': [
        "import { test } from 'node:test';",
        "import assert from 'node:assert/strict';",
        "import * as text from './text.mjs';",
        '',
        "test('capitalize', () => {",
        "  assert.equal(text.capitalize('river'), 'River');",
        '});',
        '',
        "test('countWords counts words separated by any whitespace', () => {",
        "  assert.equal(typeof text.countWords, 'function');",
        "  assert.equal(text.countWords('one two  three'), 3);",
        "  assert.equal(text.countWords('  tabs\\tand\\nnew lines '), 4);",
        '});',
        '',
        "test('countWords of blank text is zero', () => {",
        "  assert.equal(text.countWords(''), 0);",
        "  assert.equal(text.countWords('   '), 0);",
        '});',
        '',
      ].join('\n'),
    },
  },
  {
    label: 'extract-discount',
    date: '2025-01-04T00:00:00+0000',
    message: 'Add the discount refactor exercise',
    files: {
      'tasks/extract-discount/cart.mjs': [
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
        '',
      ].join('\n'),
      'tasks/extract-discount/cart.test.mjs': [
        "import { test } from 'node:test';",
        "import assert from 'node:assert/strict';",
        "import { bookTotal, toolTotal } from './cart.mjs';",
        '',
        "test('book total with a discount', () => {",
        '  assert.equal(bookTotal([1000, 2500], 10), 3150);',
        '});',
        '',
        "test('tool total with a discount', () => {",
        '  assert.equal(toolTotal([999, 1], 25), 750);',
        '});',
        '',
        "test('no discount and empty carts', () => {",
        '  assert.equal(bookTotal([], 50), 0);',
        '  assert.equal(toolTotal([300], 0), 300);',
        '});',
        '',
      ].join('\n'),
    },
  },
];

function git(cwd, args, env = {}) {
  return execFileSync(
    'git',
    [
      '-c', 'commit.gpgsign=false',
      '-c', 'core.autocrlf=false',
      '-c', 'core.fileMode=false',
      '-c', 'init.defaultBranch=main',
      // No detached `git maintenance` that still writes in the repository when it is copied.
      '-c', 'maintenance.auto=false',
      ...args,
    ],
    {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        // Ignore the machine's git configuration: hooks, templates, signing, line endings.
        // The literal /dev/null, not the null device of node:os: Git for Windows maps /dev/null
        // itself and refuses \\.\nul as a config file.
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
        TZ: 'UTC',
        ...env,
      },
    },
  ).trim();
}

/** Builds the repository in `dir` and returns `[{ label, sha }]`, oldest first. */
export function makeRepo(dir) {
  const root = resolve(dir);
  if (existsSync(root) && readdirSync(root).length > 0) throw new Error(`${root} is not empty`);
  mkdirSync(root, { recursive: true });
  git(root, ['init', '-q', '--template=']);
  const out = [];
  for (const commit of COMMITS) {
    for (const [file, content] of Object.entries(commit.files)) {
      const path = join(root, ...file.split('/'));
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content, { mode: 0o644 });
    }
    git(root, ['add', '--all']);
    git(root, ['commit', '-q', '--no-verify', '-m', commit.message], {
      GIT_AUTHOR_NAME: AUTHOR.name,
      GIT_AUTHOR_EMAIL: AUTHOR.email,
      GIT_AUTHOR_DATE: commit.date,
      GIT_COMMITTER_NAME: AUTHOR.name,
      GIT_COMMITTER_EMAIL: AUTHOR.email,
      GIT_COMMITTER_DATE: commit.date,
    });
    out.push({ label: commit.label, sha: git(root, ['rev-parse', 'HEAD']) });
  }
  return out;
}

const invokedDirectly = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const target = process.argv[2];
  if (!target) {
    process.stderr.write('usage: node examples/bench/make-repo.mjs <directory>\n');
    process.exit(2);
  }
  for (const { label, sha } of makeRepo(target)) process.stdout.write(`${sha} ${label}\n`);
}
