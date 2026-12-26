// What the direct landings of one repository leave for each other in the folder of the landing slot
// (docs/delivery.md, "When several changes wait"). Files only: `direct.mjs` and `mend.mjs` decide
// what they mean. Every file is written whole or not at all, and one that cannot be read counts as
// not there.
//
//   waiting/<task>.json   a landing that waits its turn: its task, its commit, since when, and what
//                         another landing needs to make the same commit of it
//   landed/<head>.json    the commit a batch made of the branch at <head>, and what was checked;
//                         written before the push, so it counts only once the base holds the commit
//   moved/<head>.json     the pull request's branch that the landing of the branch at <head> moved to
//                         the commit it was about to land, and the commit it held; there until the
//                         commit has landed or the branch is back
//   broken/<head>.json    what the check of a batch found of the branch at <head>, whose change broke
//                         it: read once, by that task's own landing
//   failed.json           the combinations of several changes that failed a check
import { createHash } from "node:crypto";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

const DAY_MS = 24 * 3600_000;
const HEAD = /^[0-9a-f]{40,64}$/;

const digest = (...parts) =>
  createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 32);

/** The object a file holds, or nothing. */
function read(file) {
  try {
    const value = JSON.parse(readFileSync(file, "utf8"));
    return value !== null && typeof value === "object" ? value : undefined;
  } catch {
    return undefined;
  }
}

function write(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const beside = `${file}.${process.pid}.next`;
  writeFileSync(beside, JSON.stringify(value));
  renameSync(beside, file);
}

/** The names of the files in a folder; none when nothing has made it yet. */
function namesIn(folder) {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}

const waitingFile = (dir, task) => join(dir, "waiting", `${digest(task)}.json`);

/**
 * Notes that the landing of `mine.task` waits, now. A landing that looks again keeps its place in
 * the line while its commit stays the same. One without a task's id is not noted: nobody could say
 * that it has ended.
 */
export function noteWaiting(dir, mine) {
  if (!mine.task) return;
  const file = waitingFile(dir, mine.task);
  const was = read(file);
  const since = was?.head === mine.head && Number.isFinite(was.since) ? was.since : Date.now();
  write(file, { ...mine, since, seen: Date.now() });
}

/** The landing of `task` does not wait any more. */
export function forgetWaiting(dir, task) {
  if (task) rmSync(waitingFile(dir, task), { force: true });
}

/** The landings that wait and said so within `staleMs`, the one that came first in front. */
export function waitingLandings(dir, staleMs) {
  return namesIn(join(dir, "waiting"))
    .filter((name) => name.endsWith(".json"))
    .map((name) => read(join(dir, "waiting", name)))
    .filter(
      (one) =>
        typeof one?.task === "string" &&
        HEAD.test(one.head) &&
        typeof one.cwd === "string" &&
        Date.now() - one.seen <= staleMs,
    )
    .toSorted((a, b) => a.since - b.since || (a.task < b.task ? -1 : 1));
}

const receiptFile = (dir, head) => join(dir, "landed", `${head}.json`);

/** What a batch says of the branch at `head`: `{ commit, base, checked, words, ran, moved }`. */
export function readReceipt(dir, head) {
  const receipt = read(receiptFile(dir, head));
  const whole = ["commit", "base", "checked", "words", "ran", "moved"].every(
    (name) => typeof receipt?.[name] === "string",
  );
  return whole && HEAD.test(receipt.commit) ? receipt : undefined;
}

export const writeReceipt = (dir, head, receipt) => write(receiptFile(dir, head), receipt);

export const dropReceipt = (dir, head) => rmSync(receiptFile(dir, head), { force: true });

const movedFile = (dir, head) => join(dir, "moved", `${head}.json`);

/** Notes a move before it is made: `{ task, head, remote, base, branch, was, commit }`. */
export const noteMoved = (dir, move) => write(movedFile(dir, move.head), move);

export const forgetMoved = (dir, head) => rmSync(movedFile(dir, head), { force: true });

/** The moves that landings which were stopped have left. */
export function movedBranches(dir) {
  return namesIn(join(dir, "moved"))
    .filter((name) => name.endsWith(".json"))
    .map((name) => read(join(dir, "moved", name)))
    .filter(
      (move) =>
        ["task", "remote", "base", "branch"].every((name) => typeof move?.[name] === "string") &&
        [move.head, move.was, move.commit].every((commit) => HEAD.test(commit)),
    );
}

const verdictFile = (dir, head) => join(dir, "broken", `${head}.json`);

/** What a batch found of the branch at `head`, whose change broke it: `{ base, reason, ran, moved }`. */
export function readVerdict(dir, head) {
  const verdict = read(verdictFile(dir, head));
  const whole = ["base", "reason", "ran", "moved"].every(
    (name) => typeof verdict?.[name] === "string",
  );
  return whole ? verdict : undefined;
}

export const writeVerdict = (dir, head, verdict) => write(verdictFile(dir, head), verdict);

export const dropVerdict = (dir, head) => rmSync(verdictFile(dir, head), { force: true });

/** Removes what is older than `ms` of what a task is told: it has looked long ago. */
export function forgetOlder(dir, ms) {
  for (const folder of ["landed", "moved", "broken"])
    for (const name of namesIn(join(dir, folder))) {
      const file = join(dir, folder, name);
      try {
        if (Date.now() - statSync(file).mtimeMs > ms) rmSync(file, { force: true });
      } catch {
        // Gone already.
      }
    }
}

const failedFile = (dir) => join(dir, "failed.json");

/**
 * Whether `command` failed on these very files within a day. Only asked of several changes together,
 * where the answer is to try fewer of them: a wrong yes costs a check and lands nothing.
 */
export function failedTogether(dir, command, tree) {
  const at = read(failedFile(dir))?.[digest(command, tree)];
  return Number.isFinite(at) && Date.now() - at < DAY_MS;
}

export function rememberFailed(dir, command, tree) {
  const known = Object.entries(read(failedFile(dir)) ?? {}).filter(
    ([, at]) => Date.now() - at < DAY_MS,
  );
  write(failedFile(dir), { ...Object.fromEntries(known), [digest(command, tree)]: Date.now() });
}
