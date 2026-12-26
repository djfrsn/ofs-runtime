// The trial of merging first and testing after (docs/delivery.md, "The trial"): the 20 tasks before it
// landed beside the 20 after.
//
//   node scripts/merge-first-trial.mjs [--since <time>]
//
// Minutes and rounds a task, minutes main was red, and each failure that was found on main with the
// time until it was gone. `--since` is when the change landed; without it, when the script of the
// new stage first came to the branch this checkout has. It only reads: the tasks from the logs of
// this machine's runtime with `ofs`, the runs of main from the forge with `gh`. What the forge has
// no more is said.
import { execFileSync, spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { answer } from "../factory/land/queue.mjs";
import {
  failuresOf,
  HOST,
  passed,
  REPOSITORY,
  tested,
} from "../factory/land/runs.mjs";

const FACTORY = "ofs-runtime";
const TASKS = 20;
const NEW_STAGE = "factory/land/full.mjs";
/** The browser suite was a workflow of its own before. */
const WORKFLOWS = ["ci.yml", "browser.yml"];
const PAGE = 100;
/** The forge lists no more than 1,000 runs for one question. */
const PAGES = 10;
const MINUTE = 60_000;

const time = (text) => Date.parse(text);
const minutes = (ms) => Math.round(ms / MINUTE);
const mean = (values) =>
  values.reduce((all, one) => all + one, 0) / values.length;

function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const half = sorted.length / 2;
  return mean(sorted.slice(Math.ceil(half) - 1, Math.floor(half) + 1));
}

// ---- The tasks ----

function ofs(words) {
  const ran = spawnSync(`ofs ${words} --json`, {
    shell: true,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (ran.status !== 0) throw new Error(`ofs ${words}: ${ran.stderr.trim()}`);
  return ran.stdout;
}

/** A task whose change its landing merged: from its creation to its end, and its rounds. */
function landedTask({ id }) {
  const log = ofs(`log ${id}`)
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const merged = log.some(
    ({ type, payload }) =>
      type === "output.accepted" && payload.outputs?.result === "merged",
  );
  const from = log.find(({ type }) => type === "task.created")?.time;
  const to = log.findLast(({ type }) => type === "task.completed")?.time;
  if (!merged || from === undefined || to === undefined) return undefined;
  const rounds = log.filter(
    ({ type, stage }) => type === "stage.started" && stage === "implement",
  ).length;
  return { from: time(from), to: time(to), rounds };
}

/** The first 20 of `tasks` that landed a change. */
function firstLanded(tasks) {
  const found = [];
  for (const task of tasks) {
    if (found.length === TASKS) break;
    const landed = landedTask(task);
    if (landed !== undefined) found.push(landed);
  }
  return found;
}

/**
 * The tasks on both sides of the change. One that was under way when it landed is on neither, and a
 * repair of main is no task of its own: it counts as the time a failure took to mend.
 */
function sides(since) {
  const all = JSON.parse(ofs(`tasks --factory ${FACTORY}`)).filter(
    ({ status, trigger }) =>
      status === "completed" && trigger?.automation !== "self-healing",
  );
  const byStart = all.toSorted((a, b) => time(a.createdAt) - time(b.createdAt));
  return {
    before: firstLanded(
      byStart.filter(({ updatedAt }) => time(updatedAt) < since).toReversed(),
    ),
    after: firstLanded(
      byStart.filter(({ createdAt }) => time(createdAt) >= since),
    ),
  };
}

// ---- Main ----

/** The tested runs of a workflow on main in a stretch of time, oldest first. */
function runsOf(workflow, { from, to }) {
  const range = [from, to].map((at) => new Date(at).toISOString()).join("..");
  const runs = [];
  for (let page = 1; page <= PAGES; page += 1) {
    const { workflow_runs: found = [] } = answer(
      HOST,
      [
        `repos/${REPOSITORY}/actions/workflows/${workflow}/runs?branch=main&created=${range}&per_page=${PAGE}&page=${page}`,
      ],
      "",
    );
    runs.push(...found);
    if (found.length < PAGE) break;
  }
  return runs.filter(tested).toSorted((a, b) => a.id - b.id);
}

/**
 * What failed in the runs of one workflow: the failures that were seen first in one run and gone in
 * the same later one are one finding, from the end of the first to the end of the other.
 */
function foundIn(runs) {
  const open = new Map();
  const found = [];
  for (const run of runs) {
    const failures = passed(run) ? [] : failuresOf(run);
    const names = new Map(failures.map(({ key, name }) => [key, name]));
    const at = time(run.updated_at);
    const gone = new Map();
    for (const [key, one] of open)
      if (!names.has(key)) {
        gone.set(one.run, [...(gone.get(one.run) ?? []), one.name]);
        open.delete(key);
      }
    for (const [first, all] of gone)
      found.push({ run: first, names: all, mended: at });
    for (const [key, name] of names)
      if (!open.has(key)) open.set(key, { run, name });
  }
  const left = new Map();
  for (const { run, name } of open.values())
    left.set(run, [...(left.get(run) ?? []), name]);
  return [...found, ...[...left].map(([run, names]) => ({ run, names }))];
}

/** The stretches in which the newest result of a workflow was red. */
function redIn(runs, end) {
  const red = [];
  let from;
  for (const run of runs) {
    const at = time(run.updated_at);
    if (!passed(run)) from ??= at;
    else if (from !== undefined) {
      red.push([from, at]);
      from = undefined;
    }
  }
  return from === undefined ? red : [...red, [from, end]];
}

/** How long at least one of the stretches holds. */
function together(stretches) {
  let sum = 0;
  let until = 0;
  for (const [from, to] of stretches.toSorted((a, b) => a[0] - b[0])) {
    sum += Math.max(0, to - Math.max(from, until));
    until = Math.max(until, to);
  }
  return sum;
}

function sideOf(tasks) {
  if (tasks.length === 0) return undefined;
  const span = {
    from: Math.min(...tasks.map(({ from }) => from)),
    to: Math.max(...tasks.map(({ to }) => to)),
  };
  const unread = [];
  const workflows = WORKFLOWS.map((workflow) => {
    try {
      return runsOf(workflow, span);
    } catch (error) {
      unread.push(`${workflow}: ${error.message}`);
      return [];
    }
  });
  return {
    tasks,
    span,
    unread,
    red: together(workflows.flatMap((runs) => redIn(runs, span.to))),
    found: workflows
      .flatMap(foundIn)
      .toSorted((a, b) => a.run.id - b.run.id)
      .map((one) => ({
        ...one,
        took:
          one.mended === undefined
            ? undefined
            : minutes(one.mended - time(one.run.updated_at)),
      })),
  };
}

// ---- What is printed ----

const cell = (side, text) => (side === undefined ? "no task yet" : text(side));

const ROWS = [
  ["Tasks", ({ tasks }) => String(tasks.length)],
  [
    "Minutes a task (median)",
    ({ tasks }) => String(minutes(median(tasks.map((t) => t.to - t.from)))),
  ],
  [
    "Rounds a task (mean)",
    ({ tasks }) => mean(tasks.map(({ rounds }) => rounds)).toFixed(1),
  ],
  [
    "Minutes main was red",
    ({ red, span }) =>
      `${minutes(red)} of ${minutes(span.to - span.from)} (${Math.round((100 * red) / Math.max(1, span.to - span.from))}%)`,
  ],
  ["Failures found after a merge", ({ found }) => String(found.length)],
  [
    "Minutes to mend one (median)",
    ({ found }) => {
      const took = found.flatMap(({ took: one }) => one ?? []);
      return took.length === 0 ? "none mended" : String(median(took));
    },
  ],
];

function print({ before, after }, since) {
  const lines = [
    `The change landed at ${new Date(since).toISOString()}.`,
    "",
    "| | Before | After |",
    "| --- | --- | --- |",
    ...ROWS.map(
      ([label, text]) =>
        `| ${label} | ${cell(before, text)} | ${cell(after, text)} |`,
    ),
  ];
  for (const [name, side] of [
    ["before", before],
    ["after", after],
  ]) {
    if (side === undefined) continue;
    for (const one of side.unread) lines.push("", `Not read, ${name}: ${one}`);
    if (side.found.length > 0) lines.push("", `Failures on main ${name}:`, "");
    for (const { run, names, took } of side.found) {
      const more = names.length > 1 ? ` and ${names.length - 1} more` : "";
      const mend = took === undefined ? "still there" : `${took} minutes`;
      lines.push(`- ${run.head_sha.slice(0, 12)}: ${names[0]}${more}: ${mend}`);
    }
  }
  process.stdout.write(`${lines.join("\n")}\n`);
}

function landedAt() {
  const said = execFileSync(
    "git",
    ["log", "--diff-filter=A", "--format=%cI", "--", NEW_STAGE],
    { encoding: "utf8" },
  );
  const first = said.trim().split("\n").at(-1);
  if (!first)
    throw new Error(
      `no commit here has added ${NEW_STAGE}: give the time with --since`,
    );
  return time(first);
}

try {
  const { values } = parseArgs({ options: { since: { type: "string" } } });
  const since = values.since === undefined ? landedAt() : time(values.since);
  if (Number.isNaN(since))
    throw new Error("--since takes a time, such as 2026-01-31T12:00Z");
  const { before, after } = sides(since);
  print({ before: sideOf(before), after: sideOf(after) }, since);
} catch (error) {
  process.stderr.write(`merge-first-trial: ${error.message}\n`);
  process.exitCode = 1;
}
