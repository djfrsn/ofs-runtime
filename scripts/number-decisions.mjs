// Gives the decisions of merged changes their numbers.
//
// Changes made at the same time cannot each take "the next free row" of docs/decisions.md: they
// would take the same one, and two branches that each append a row to one table conflict on the
// forge. So a change writes its rows into a file of its own, docs/decisions/<word>.md, with a
// placeholder id (`D-`, a word for the change, a number: the pattern below) in the number column
// and in every reference to the decision. Nothing is numbered when it is merged. Now
// and then a person runs this script on the main branch, and no release waits for it: it moves the rows of those files to the
// end of the table, in the order of the file names, removes the files, gives each row the number
// after the table's highest, and gives every reference in a file git does not ignore that number. A
// placeholder row written into the table itself is numbered the same way.
//
//   node scripts/number-decisions.mjs           move and number the placeholders
//   node scripts/number-decisions.mjs --check   exit 1 when the table holds a placeholder, a
//                                               reference has no row, a file of rows holds
//                                               anything else, or the numbers do not rise
import { execFileSync } from "node:child_process";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const TABLE = "docs/decisions.md";
/** Where a change puts its rows until they are numbered: one file per change. */
const PENDING = /^docs\/decisions\/[^/]+\.md$/;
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

/**
 * The repository's files that are text, read as UTF-8: the tracked ones and the new ones git does
 * not ignore, because a change is checked before its files are committed.
 */
function repositoryText(root) {
  const listed = [
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
  ];
  const names = execFileSync("git", listed, { cwd: root, encoding: "utf8" })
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

/** The rows waiting in the files of changes, by file name, and what in those files is not one. */
function pendingRows(files) {
  const rows = [];
  const problems = [];
  const names = [...files.keys()]
    .filter((name) => PENDING.test(name))
    .toSorted();
  for (const name of names)
    for (const line of files.get(name).split("\n")) {
      if (line.trim() === "") continue;
      const id = ROW.exec(line)?.[1];
      if (id?.startsWith("D-") && id.match(PLACEHOLDER)?.[0] === id)
        rows.push({ name, id, line });
      else
        problems.push(
          `${name} holds a line that is not a row with a placeholder id: ${line.slice(0, 60)}`,
        );
    }
  return { names, rows, problems };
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
  const files = repositoryText(root);
  const table = files.get(TABLE);
  if (table === undefined)
    fail(`${TABLE} is not a file of the repository ${root}`);

  const ids = rowIds(table);
  const numbers = ids.filter((id) => /^\d+$/.test(id)).map(Number);
  const inTable = ids.filter((id) => id.startsWith("D-"));
  const pending = pendingRows(files);
  const placeholders = [...inTable, ...pending.rows.map((row) => row.id)];
  const problems = [
    ...pending.problems,
    ...findProblems(files, numbers, placeholders),
  ];
  if (check)
    for (const id of inTable)
      problems.push(
        `${id} has no number yet (run this script without --check)`,
      );
  if (problems.length > 0) fail(problems.join("\n  "));

  if (check) {
    process.stdout.write(
      `number-decisions: ${numbers.length} rows, the last is ${numbers.at(-1) ?? 0}; ${pending.rows.length} waiting in ${pending.names.length} files\n`,
    );
    return;
  }
  if (placeholders.length === 0) {
    process.stdout.write("number-decisions: no placeholder to number\n");
    return;
  }
  // The waiting rows go to the end of the table, and their files go.
  if (pending.rows.length > 0) {
    const moved = pending.rows.map((row) => row.line).join("\n");
    files.set(TABLE, `${table.replace(/\n*$/, "")}\n${moved}\n`);
    writeFileSync(join(root, TABLE), files.get(TABLE));
    for (const name of pending.names) {
      unlinkSync(join(root, name));
      files.delete(name);
    }
  }
  number(root, files, numbers, placeholders);
}

main();
