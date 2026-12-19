// Gives the placeholder decisions of a branch their numbers.
//
// Changes made at the same time cannot each take "the next free row" of docs/decisions.md: they
// would take the same one. So a change writes a placeholder id (`D-`, a word for the change, a
// number: the pattern below) in the number column and in every reference to the decision, and whoever merges it runs this script
// once, on top of the branch it is merged into. Each placeholder row gets the number after the
// table's highest, in the order of the table, and every reference to it in a tracked file gets the same number.
//
//   node scripts/number-decisions.mjs           number the placeholders
//   node scripts/number-decisions.mjs --check   exit 1 when a placeholder is left, or the
//                                               numbers of the table do not rise
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const TABLE = "docs/decisions.md";
/** A placeholder id: `D-`, a slug of lower-case words, and a number. */
const PLACEHOLDER = /\bD-[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*-\d+\b/g;
const ROW = /^\| (\S+) \|/;

function fail(message) {
  process.stderr.write(`number-decisions: ${message}\n`);
  process.exit(1);
}

/** The ids of the table's rows, in order: numbers and placeholders. */
function rowIds(text) {
  const ids = [];
  for (const line of text.split("\n")) {
    const id = ROW.exec(line)?.[1];
    if (id !== undefined && (/^\d+$/.test(id) || id.startsWith("D-")))
      ids.push(id);
  }
  return ids;
}

/** Tracked files that are text, read as UTF-8. */
function trackedText(root) {
  const names = execFileSync("git", ["ls-files", "-z"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\0")
    .filter((name) => name !== "" && name !== "package-lock.json");
  const files = new Map();
  for (const name of names) {
    let text;
    try {
      text = readFileSync(join(root, name), "utf8");
    } catch {
      continue; // a submodule, a broken link
    }
    if (!text.includes("\0")) files.set(name, text);
  }
  return files;
}

/** What is wrong with the table and the references, one line each. */
function findProblems(files, numbers, placeholders) {
  const problems = [];
  // Blocks of numbers were reserved in the past, so the table has gaps; it never goes back.
  numbers.forEach((n, i) => {
    const before = numbers[i - 1];
    if (before !== undefined && n <= before)
      problems.push(`${TABLE} holds ${n} after ${before}`);
  });
  const twice = placeholders.filter((id, i) => placeholders.indexOf(id) !== i);
  for (const id of twice) problems.push(`${id} is the id of two rows`);

  const used = new Map();
  for (const [name, text] of files)
    for (const id of text.match(PLACEHOLDER) ?? [])
      used.set(id, [...(used.get(id) ?? []), name]);
  for (const [id, where] of used)
    if (!placeholders.includes(id))
      problems.push(
        `${id} is referenced in ${[...new Set(where)].join(", ")} and has no row in ${TABLE}`,
      );
  return problems;
}

/** Writes the numbers into every file that names a placeholder. */
function number(root, files, numbers, placeholders) {
  const given = new Map(
    placeholders.map((id, i) => [id, String((numbers.at(-1) ?? 0) + i + 1)]),
  );
  let changed = 0;
  for (const [name, text] of files) {
    const next = text.replace(PLACEHOLDER, (id) => given.get(id) ?? id);
    if (next === text) continue;
    writeFileSync(join(root, name), next);
    changed += 1;
  }
  for (const [id, n] of given) process.stdout.write(`${id} -> ${n}\n`);
  process.stdout.write(
    `number-decisions: ${given.size} decisions numbered in ${changed} files\n`,
  );
}

function main() {
  const root = process.cwd();
  const check = process.argv.includes("--check");
  const files = trackedText(root);
  const table = files.get(TABLE);
  if (table === undefined) fail(`${TABLE} is not a tracked file of ${root}`);

  const ids = rowIds(table);
  const numbers = ids.filter((id) => /^\d+$/.test(id)).map(Number);
  const placeholders = ids.filter((id) => id.startsWith("D-"));
  const problems = findProblems(files, numbers, placeholders);
  if (check)
    for (const id of placeholders)
      problems.push(
        `${id} has no number yet (run this script without --check)`,
      );
  if (problems.length > 0) fail(problems.join("\n  "));

  if (check)
    process.stdout.write(
      `number-decisions: ${numbers.length} rows, the last is ${numbers.at(-1) ?? 0}\n`,
    );
  else if (placeholders.length === 0)
    process.stdout.write("number-decisions: no placeholder to number\n");
  else number(root, files, numbers, placeholders);
}

main();
