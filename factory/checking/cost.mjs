// What checking a change costs, this week beside earlier ones (docs/quality.md, "What checking
// costs"):
//
//   node factory/checking/cost.mjs          prints the measurement, for a person; starts nothing
//   node checking/cost.mjs --loop ...       the command of the automation `checking-cost`: lists one
//                                           item when a task is to start, and says why or why not on
//                                           standard error, which the poll's record keeps
//
// `--over` is how many percent start a task, and `--since` the day that counts as the last
// improvement until a task of the loop has landed after it. Both are written in the automation's
// file, and a person's command takes them from there.
//
// The runs come from the forge by `gh`, the tasks from this runtime by `ofs`. Nothing is kept: a
// command that is stopped has started nothing, and the next one reads everything again.
import { exec, execFile } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs, promisify } from "node:util";
import { decide } from "./decide.mjs";
import { forge } from "./forge.mjs";
import { table, WEEK, weekOf } from "./measure.mjs";

const FACTORY = "ofs-runtime";
/** The ticket of every task about this, one that a person starts too: so the loop measures that one as well. */
export const TICKET = "X-cheaper-checks";
const FILE = new URL("../automations/checking-cost/automation.md", import.meta.url);
const ENDED = new Set(["completed", "failed", "cancelled"]);
const BUFFER = 256 * 1024 * 1024;
/** How many questions are with the forge at once, and how often one is asked. */
const AT_ONCE = 6;
const TRIES = 3;

const execute = promisify(execFile);

const CRITERIA = [
  "Given the measurement in the request, when a change is checked with this one in place, then machine minutes for each landed change or the wait for a result is lower than in the measured week, as the runs or timings named with this change show.",
  "Given everything that was checked before, when a change is checked, then all of it is still checked, on every system it was checked on, with nothing skipped.",
  "Given the time ceilings of the jobs, when the change lands, then none is higher than before.",
];

function requestOf(text) {
  return `${text}

This is the whole measurement. The minutes are of the workflow \`ci\` only. Compare the numbers of files with the minutes, to tell growth of the code from growth of its cost.

Find where the largest saving is before you change anything: fewer runs for each landed change, one system's share, setup that every job repeats, or slow tests. Go for that one. \`docs/quality.md\` ("What CI runs", "Time is pinned") says how the jobs are cut and why.

Drop no check, skip no test and raise no ceiling in \`quality/pins/time.json\`. Say in the summary what the change saves in the numbers of the table: machine minutes for each landed change, by system, and the wait for a result, before and after, and how you worked them out. The next measurement holds the task to them.`;
}

/** What a task cost, in words. */
function priceOf(cost) {
  if (cost?.reportedUsd === undefined) return "an amount nobody reported";
  const more = cost.notReported + cost.estimated > 0 ? "at least " : "";
  return `${more}$${cost.reportedUsd.toFixed(2)}`;
}

/** The measures a task was started for, from its item's key; both for one that a person started. */
function measuresOf({ trigger }) {
  const named = /^([a-z+]+)@/.exec(trigger?.key ?? "")?.[1].split("+");
  return named ?? ["minutes", "wait"];
}

/**
 * The commit a task's change is on main with, or undefined: the one it was resolved with, by a
 * person or by the runtime that found its work there, or that of a stage that ended with
 * `result: merged` (`land`, or `merge` when a person merged the pull request), or that of the
 * newest merge the runtime only noticed.
 */
function commitOf({ resolved, outputs, interventions = [] }) {
  const merged = Object.values(outputs ?? {}).find((stage) => stage?.outputs?.result === "merged");
  const noticed = interventions.findLast(({ kind, noticed }) => kind === "merge" && noticed?.commit);
  return resolved?.commit || merged?.outputs.commit || noticed?.noticed.commit || undefined;
}

/**
 * The tasks about this since a day: one that is open, the newest that ended, and when the newest
 * that landed did.
 */
async function history(ofs, madeAt, since) {
  const mine = (await ofs(["tasks", "--factory", FACTORY]))
    .filter(({ ticket }) => ticket === TICKET)
    .toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const open = mine.find(({ status }) => !ENDED.has(status))?.id;
  let last;
  for (const task of mine) {
    if (!ENDED.has(task.status) || Date.parse(task.createdAt) < since) continue;
    const shown = await ofs(["show", task.id]);
    const commit = commitOf(shown);
    const landed = commit === undefined ? undefined : await madeAt(commit);
    last ??= {
      id: task.id,
      status: task.status,
      cost: priceOf(shown.cost),
      measures: measuresOf(task),
      ...(landed !== undefined && { landed }),
    };
    if (landed !== undefined) return { open, last, improved: landed };
  }
  return { open, last, improved: since };
}

/**
 * The measurement and what follows from it: `short` and `full`, without and with a row for each
 * job, and the `item` when a task is to start. `gh` and `ofs` run the programs: `gh(args)` gives
 * what it printed, `ofs(args)` the JSON it answered.
 */
export async function look({ gh, ofs, now, over, since }) {
  const { read, madeAt } = forge(gh);
  const week = async (from, to) => weekOf(await read(from, to));
  const { open, last, improved } = await history(ofs, madeAt, since);
  const [own, before, base, earlier] = await Promise.all([
    week(now - WEEK, now),
    week(now - 2 * WEEK, now - WEEK),
    week(improved, Math.min(improved + WEEK, now)),
    last?.landed === undefined ? undefined : week(improved - WEEK, improved),
  ]);
  const ended = earlier === undefined ? last : { ...last, before: earlier, after: base };
  const { text, measures } = decide({ now, over, week: own, base, improved, open, last: ended });
  const columns = [
    { title: "This week", week: own },
    { title: "The week before", week: before },
    { title: "The week of the last improvement", week: base },
  ];
  const said = (byJob) => `${table(columns, byJob)}\n\n${text}`;
  const found = { short: said(false), full: said(true) };
  if (measures === undefined) return found;
  return {
    ...found,
    item: {
      // A task of an earlier look is open or ended, and either is seen before this: the day is enough.
      key: `${measures.join("+")}@${new Date(now).toISOString().slice(0, 10)}`,
      ticket: TICKET,
      title: "Make checking a change cheaper",
      request: requestOf(found.full),
      criteria: CRITERIA,
    },
  };
}

/** The options of the automation's command, as its file has them. */
export function optionsOf(file) {
  const run = /^\s*run: node checking\/cost\.mjs (.*)$/m.exec(file)?.[1];
  if (run === undefined) throw new Error("the automation's file has no command of this script");
  return run.trim().split(/\s+/);
}

export function read(args) {
  const { values } = parseArgs({
    args,
    options: { loop: { type: "boolean" }, over: { type: "string" }, since: { type: "string" } },
  });
  const over = Number(values.over);
  const since = Date.parse(values.since ?? "");
  if (!(over > 0)) throw new Error("--over takes a number of percent, above 0");
  if (Number.isNaN(since)) throw new Error("--since takes a day, such as 2026-01-31");
  return { over, since };
}

const waiting = [];
let asking = 0;
async function gh(args) {
  if (asking >= AT_ONCE) await new Promise((resume) => waiting.push(resume));
  else asking += 1;
  try {
    for (let tried = 1; ; tried += 1) {
      try {
        return (await execute("gh", args, { maxBuffer: BUFFER, timeout: 60_000 })).stdout;
      } catch (error) {
        if (tried === TRIES) throw error;
      }
    }
  } finally {
    // The place goes to the next one that waits, or is given back.
    const next = waiting.shift();
    if (next === undefined) asking -= 1;
    else next();
  }
}

/** Asks the runtime's own CLI, which it puts first on the PATH of a poll's command. */
async function ofs(args) {
  // By the shell, which finds `ofs.cmd` on Windows; no word of it comes from outside.
  const asked = ["ofs", ...args, "--json"].join(" ");
  return JSON.parse((await promisify(exec)(asked, { maxBuffer: BUFFER })).stdout);
}

async function main(own) {
  const loop = own.includes("--loop");
  const options = read(own.length > 0 ? own : optionsOf(readFileSync(FILE, "utf8")));
  const { short, full, item } = await look({ gh, ofs, now: Date.now(), ...options });
  if (!loop) process.stdout.write(`${full}\n`);
  else {
    process.stderr.write(`${short}\n`);
    if (item !== undefined) process.stdout.write(`${JSON.stringify(item)}\n`);
  }
}

const script = process.argv[1];
if (script && import.meta.url === pathToFileURL(realpathSync(script)).href) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    // What the program said, and not the whole question it was asked.
    process.stderr.write(`checking-cost: ${error.stderr?.trim() || error.message}\n`);
    process.exitCode = 1;
  }
}
