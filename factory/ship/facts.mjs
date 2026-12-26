// Says whether a delivered change may land without a person's answer (docs/delivery.md, "What lands
// without an answer"): its review approved it with nothing above a low note, and it touches no guard.
// Each fact is read from the runtime's log of the task, from git and, for a task the queue started, from
// the queue's history. No model is asked, and what cannot be read does not hold.
//
//   node factory/ship/facts.mjs            prints the facts as JSON; exit code 0 when nobody has to be
//                                          asked, 1 for everything else. The `ship` gate asks this.
//   node factory/ship/facts.mjs --record   the stage `ship_facts`: the same as the stage's outputs, which
//                                          are the record that --list reads
//   node factory/ship/facts.mjs --why      the line a note starts with when a fact does not hold
//   node factory/ship/facts.mjs --list [--days <n>] [--json]
//                                          what landed unasked in the last n days (7), newest first
//
// The file is the task's own copy. The gate asks it only while every file of `factory/` in the task's
// worktree is main's (`openIf` in factory.yaml): what a task's own version says closes no gate.
//
// Environment: OFS_TASK_ID, OFS_TASK_BASE and OFS_OUTPUTS_FILE, which the runtime sets, and for the
// stage SHIP_UNASKED, which turns the rule on.
import { realpathSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { git, gitSaid, plain } from "../land/direct.mjs";
import { groupNamed } from "../land/groups.mjs";
import { FACTORY, logOf, ofs } from "../poll/findings.mjs";
import { historyOf, planProblem } from "./planned.mjs";

const STAGE = "ship_facts";
/** Most files of a change that lands unasked: above it a person should at least see the title. */
export const MOST_FILES = 40;
/** The one automation whose changes may: its tasks mend the notes of reviews, one small batch each. */
const SMALL_FINDINGS = "small-findings";
const LINE = "Not landed on its review alone: ";
const DAY_MS = 24 * 3600_000;

// ---- What is a guard ----

/** Folders, from the root of the repository. */
export const GUARDED_FOLDERS = [
  "factory/",
  "quality/",
  ".github/",
  "scripts/",
  "app/quality/",
  "tools/",
  // What an agent may run, what is hidden from it, and the identities a delivery acts as.
  "src/harness/",
  "src/identity/",
  // Who may act: through the page, through an agent's tools, and which changes need no person.
  "src/app/server/",
  "src/mcp/",
  "src/autonomy/",
];

export const GUARDED_FILES = [
  "guarantees.yaml",
  "CONTRIBUTING.md",
  "docs/security.md",
  "docs/principles.md",
  // Who may answer a gate or give a person's command, and what an answer is taken from.
  "src/cli/actions/accept.ts",
  "src/cli/actions/answer.ts",
  "src/cli/actions/cancel.ts",
  "src/cli/actions/reopen.ts",
  "src/cli/actions/resolve-task.ts",
  "src/cli/actions/retry.ts",
  "src/cli/actions/say.ts",
  "src/cli/human-terminal.ts",
  "src/exec/answerer.ts",
  "src/exec/edge-gate.ts",
  "src/exec/factory-accept.ts",
  "src/exec/gate-check.ts",
  "src/exec/gates.ts",
  "src/exec/run-to.ts",
  "src/registry/delegates.ts",
  "src/runtime/accept-change.ts",
  "src/runtime/actor.ts",
  "src/runtime/agent-marker.ts",
  "src/runtime/approve-proposal.ts",
  "src/runtime/delegate.ts",
  "src/runtime/delegate-accept.ts",
  "src/runtime/delegate-commands.ts",
  "src/runtime/delegate-rule.ts",
  "src/runtime/human.ts",
  "src/runtime/resolve.ts",
  // Who reaches the control room: the `Host` values it takes, its headers, and that it listens on loopback.
  "src/ui/server/http.ts",
  "src/ui/server/loopback.ts",
  // What a turn that may change no file is held to, and what a benchmark's agents are kept from.
  "src/exec/turn-guard.ts",
  "src/registry/turn-guard-git.ts",
  "src/runtime/trial-apart.ts",
  "src/runtime/trial-conversations.ts",
  // What a proposal may change of a factory.
  "src/improve/control-view.ts",
  "src/improve/loosen.ts",
  // Secrets, and what a command is given.
  "src/exec/command-env.ts",
  "src/model/credential-text.ts",
  "src/model/secrets.ts",
  "src/plugins/credentials.ts",
  "src/proof/collect.ts",
  // Which review a change gets.
  "src/review/policy.ts",
  "src/review/risk.ts",
];

/** By name, in any folder: what the packages are, how the checks run, and what every agent is told. */
const GUARDED_NAMES =
  /^(?:claude\.md|package\.json|package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|bun\.lockb|.+\.lock|(?:tsconfig|biome|\.?eslint|vitest|\.oxlintrc|knip).*)$/;

const FILES = new Set(GUARDED_FILES.map((file) => file.toLowerCase()));

/** Whether a path is one of the guards. A disk that ignores case has one file for both spellings. */
export function isGuarded(path) {
  const file = path.toLowerCase();
  return (
    FILES.has(file) ||
    GUARDED_FOLDERS.some((folder) => file.startsWith(folder)) ||
    GUARDED_NAMES.test(basename(file))
  );
}

// ---- What a change does to a test ----

const isTest = (path) => /^test\/|\.(?:test|spec)\.\w+$/.test(path);
const SKIPS = /\.(skip|skipIf|runIf|only|todo)\b|\b(skip|only|todo)\s*:/;
const RETRIES = /\bretry\s*:/;
/** A number, a name, or a few of them multiplied or added. */
const TERM = String.raw`(?:\d[\d_]*|[A-Za-z_$][\w$.]*)`;
const VALUE = String.raw`${TERM}(?:\s*[*+]\s*${TERM})*`;
/** A limit by its name. */
const LIMIT = /\b(?:\w*_)?(?:test|hook|teardown)?timeout(?:_?ms)?\b["']?\s*[:=](?!=)([^,;)}]*)/gi;
/** A limit as the last argument of a test, behind the end of its body. */
const BEHIND = new RegExp(String.raw`^\s*[\])}]+,\s*(${VALUE})\s*,?\s*\)`);
/** The same on a line of its own, and in a test of one line: there a name has to sound like a limit. */
const ALONE = new RegExp(String.raw`^\s*(${VALUE})\s*,?\s*$`);
const ONE_LINE = new RegExp(
  String.raw`^\s*(?:it|test|describe|(?:before|after)(?:All|Each))\b.*,\s*(${VALUE})\s*\)\s*;?\s*$`,
);
const SOUNDS = /_MS\b|[a-z\d]Ms\b|timeout|limit|seconds|minutes|T(?:imeout|IMEOUT)|L(?:imit|IMIT)|S(?:econds|ECONDS)|M(?:inutes|INUTES)/;
const CONSTANT = new RegExp(
  String.raw`^\s*(?:export\s+)?(?:const|let|var)\s+([\w$]+)(?:\s*:\s*\w+)?\s*=\s*(${VALUE})\s*;?\s*$`,
);

/** A product of numbers as a number, and anything else as it is written. */
function valueOf(text) {
  const said = text.trim().replaceAll("_", "");
  return /^\d+(?:\s*\*\s*\d+)*$/.test(said)
    ? said.split("*").reduce((product, one) => product * Number(one), 1)
    : text.trim();
}

/** A constant by the way it is written. */
const CAPITALS = /^[A-Z][A-Z\d_]*$/;
const uncommented = (line) => line.replace(/\s+(?:\/\/.*|\/\*.*\*\/\s*)$/, "");

/** The time limits a line of a test sets. */
function limitsIn(written) {
  const line = uncommented(written);
  const alone = valueOf(ALONE.exec(line)?.[1] ?? "");
  const inLine = valueOf(ONE_LINE.exec(line)?.[1] ?? "");
  const sounds = (value) => typeof value === "string" && SOUNDS.test(value);
  return [
    ...[...line.matchAll(LIMIT)].map(([, value]) => valueOf(value)),
    ...[BEHIND.exec(line)].filter(Boolean).map(([, value]) => valueOf(value)),
    // A short number on a line of its own is an entry of a list.
    ...(alone >= 1000 || sounds(alone) ? [alone] : []),
    ...(typeof inLine === "number" || sounds(inLine) || CAPITALS.test(inLine) ? [inLine] : []),
  ];
}

/**
 * Whether a limit is above those it replaces, as the words for `what`; undefined when none is. What a
 * name stands for is not known, so a new one may be.
 */
function raised(added, removed, what) {
  const numbers = (all) => all.filter((one) => typeof one === "number").toSorted((a, b) => b - a);
  const before = numbers(removed);
  const named = added.find((one) => typeof one === "string" && !removed.includes(one));
  if (named !== undefined) return `may raise ${what} (${plain(named, 60)})`;
  return numbers(added).some((limit, at) => limit > (before[at] ?? 0)) ? `sets or raises ${what}` : undefined;
}

const NO_LIMIT = new Set(["null", "undefined", "true", "false"]);

/** The constants of these lines that may be a limit, by name. */
const constantsIn = (lines) =>
  new Map(
    lines
      .map((line) => CONSTANT.exec(uncommented(line)))
      .filter((found) => found && !NO_LIMIT.has(found[2]) && (CAPITALS.test(found[1]) || SOUNDS.test(found[1])))
      .map(([, name, value]) => [name, valueOf(value)]),
  );

const linesOf = (text, sign) =>
  text
    .split("\n")
    .filter((line) => line.startsWith(sign))
    .map((line) => line.slice(1));

/**
 * What the change of one test file weakens, in a few words; undefined for nothing. `diff` is without
 * context. In a `fresh` file no limit was raised: there was none before.
 */
export function weakens(diff, fresh) {
  const [, ...hunks] = diff.split(/^@@ .*$/m);
  for (const hunk of hunks) {
    const added = linesOf(hunk, "+");
    for (const line of added) {
      const [, called, named] = SKIPS.exec(line) ?? [];
      if (called ?? named) return `adds ${called ? "." : ""}${called ?? named}`;
      if (RETRIES.test(line)) return "adds a retry";
    }
    const how = raised(added.flatMap(limitsIn), linesOf(hunk, "-").flatMap(limitsIn), "a timeout");
    if (!fresh && how) return how;
  }
  // A constant may be named far from the test it limits.
  const body = hunks.join("\n");
  const before = constantsIn(linesOf(body, "-"));
  for (const [name, value] of constantsIn(linesOf(body, "+"))) {
    const how = before.has(name) && raised([value], [before.get(name)], name);
    if (how) return how;
  }
  return undefined;
}

// ---- The change ----

function must(args, what) {
  const run = git(args);
  if (!run.ok) throw new Error(`git could not ${what}${gitSaid(run)}`);
  return run.out;
}

/** As the files are, whatever the attributes and the settings of this checkout say of them. */
const DIFF = ["--literal-pathspecs", "diff", "--no-renames", "--no-ext-diff", "--no-textconv", "--no-color", "--text"];

/** What the task's branch changed against `base`, as git has it in this worktree. */
export function changeOf(base) {
  if (!/^[0-9a-f]{40,64}$/.test(base ?? "")) throw new Error("the task's log holds no base commit");
  const listed = must([...DIFF, "--name-status", "-z", base, "HEAD"], "list the changed files").split("\0");
  const files = [];
  for (let at = 0; at + 1 < listed.length; at += 2) files.push({ status: listed[at], path: listed[at + 1] });
  const change = {
    head: must(["rev-parse", "HEAD"], "read the task's branch"),
    clean: must(["status", "--porcelain"], "read the task's worktree") === "",
    files: files.map(({ path }) => path),
    guarded: files.map(({ path }) => path).filter(isGuarded),
    weaker: [],
  };
  // Its size alone asks a person, so the tests of a larger one are not read.
  if (files.length > MOST_FILES) return change;
  for (const { status, path } of files.filter((file) => isTest(file.path))) {
    if (status === "D") {
      change.weaker.push(`it deletes ${path}`);
      continue;
    }
    const texts = [...(status === "A" ? [] : [base]), "HEAD"].map((commit) =>
      must(["show", `${commit}:${path}`], "read a test"),
    );
    if (texts.some((text) => ["data", "protection"].includes(groupNamed(text)))) change.guarded.push(path);
    const how = weakens(must([...DIFF, "-U0", base, "HEAD", "--", path], "read a change"), status === "A");
    if (how !== undefined) change.weaker.push(`it ${how} in ${path}`);
  }
  return change;
}

// ---- The facts ----

const outputsOf = (event) => event?.payload.outputs ?? {};
const lastOutputs = (log, stage) =>
  log.findLastIndex((event) => event.type === "output.accepted" && event.stage === stage);

/** The criteria in force: those of the request, or of the last answer that changed them. */
const criteriaOf = (log) =>
  log
    .filter(({ type }) => type === "task.created" || type === "gate.answered")
    .findLast(({ payload }) => payload.criteria !== undefined)?.payload.criteria ?? [];

/** Why the last review does not carry the delivered commit; undefined when it does. */
function reviewProblem(log, at, head, clean) {
  if (at === -1) return "no review is recorded";
  if (outputsOf(log[at]).verdict !== "approved") return "its last review did not approve it";
  const start = log.findLastIndex(({ type, stage }, n) => n < at && type === "stage.started" && stage === "review");
  if (log.slice(at).some(({ type, stage }) => type === "stage.started" && stage === "review"))
    return "its last review has not ended";
  const reviewer = log.slice(start, at).findLast(({ type }) => type === "review.assigned")?.payload;
  if (!["different-family", "different-model"].includes(reviewer?.independence))
    return "no reviewer of another model than the implementer's is recorded";
  // From the reviewed commit to the pushed one only by the merges the runtime made of it and main.
  let commit = log[start]?.payload.headCommit ?? undefined;
  for (const { type, payload } of log.slice(at)) {
    if (type !== "deliver.synced" || payload.outcome !== "merged") continue;
    commit = payload.head === commit ? payload.merged : undefined;
  }
  const pushed = log.slice(at).findLast(({ type }) => type === "deliver.pushed")?.payload.commit;
  return commit !== undefined && commit === pushed && pushed === head && clean
    ? undefined
    : "the delivered commit is not the reviewed one";
}

function findingProblem(findings) {
  const place = ({ file, line }) => plain(`${file}:${line}`, 120);
  const high = findings.find(({ severity }) => severity !== "low");
  if (high) return `its review has a finding of severity ${plain(high.severity, 20)} (${place(high)})`;
  const security = findings.find(({ category, blocks }) => category === "security" || blocks === "security");
  return security && `its review has a finding of category security (${place(security)})`;
}

function criteriaProblem(log, { criteria = [] }) {
  const met = new Set(criteria.filter((one) => one.met === true).map(({ id }) => id));
  const asked = [...criteriaOf(log), ...criteria].map(({ id }) => id);
  if (asked.length === 0) return "no criterion is recorded";
  const open = asked.find((id) => !met.has(id));
  return open && `${plain(open, 20)} is not recorded as met`;
}

function returnProblem(log) {
  const back = log.some(
    (event) =>
      event.type === "output.accepted" &&
      event.stage === "land" &&
      !["merged", "delivered"].includes(outputsOf(event).result),
  );
  if (back) return "the landing sent it back before";
  // Who sent it back sees what became of it, whatever the review says of their note.
  const rework = ({ type, payload }) =>
    type === "gate.answered" && payload.gate === "ship" && payload.choice === "rework";
  if (log.some(rework)) return "it was sent back at the ship gate before";
  if (log.some(({ type, payload }) => type === "edge.chosen" && payload.atVisitLimit?.answer === "accept"))
    return "it was accepted at a visit limit";
  const delivered = new Set(
    log.filter(({ type }) => type === "message.delivered").flatMap(({ payload }) => payload.messages),
  );
  const waits = log.find(({ type, id }) => type === "message.sent" && !delivered.has(id));
  return waits && `a message to its ${plain(waits.payload.to, 40)} is not answered yet`;
}

// A coding agent's session outside any task counts as the person's own, as for the runtime
// (`askedFor` in src/exec/attended.ts): the log cannot tell whose session it was.
const isAccepted = (actor) => actor?.ofTask !== true && ["person", "delegate", "agent"].includes(actor?.kind);

const queueStart = (log) => log.find(({ type }) => type === "queue.started")?.payload;

function starterProblem(log, { id, history }) {
  const { trigger, actor } = log.find(({ type }) => type === "task.created")?.payload ?? {};
  if (trigger !== undefined)
    return trigger.automation === SMALL_FINDINGS
      ? undefined
      : `the automation ${plain(trigger.automation, 60)} started it`;
  if (log.some(({ type }) => type === "task.from_proposal")) return "a proposal started it";
  if (log.some(({ type }) => type === "complaint.fix_started")) return "it was started for complaints";
  const start = queueStart(log);
  if (start !== undefined) return planProblem(history, { key: start.key, id }, isAccepted);
  if (actor?.ofTask === true) return "another task started it";
  return isAccepted(actor) ? undefined : "its log names nobody who started it";
}

const more = ([first, ...rest]) => `${plain(first, 200)}${rest.length > 0 ? ` and ${rest.length} more` : ""}`;

/**
 * Each fact with whether it holds and, when it does not, why in a few words. `planned` has the task's
 * id and, for one the queue started, the `history` of its entry there.
 */
export function factsOf(log, { head, clean, files, guarded, weaker }, planned = {}) {
  const at = lastOutputs(log, "review");
  const review = outputsOf(log[at]);
  const { findings = [] } = review;
  const why = {
    review: reviewProblem(log, at, head, clean),
    findings: at === -1 ? "no review is recorded" : findingProblem(findings),
    criteria: criteriaProblem(log, review),
    guards: guarded.length > 0 ? `it touches a guard: ${more(guarded)}` : undefined,
    tests: weaker.length > 0 ? more(weaker) : undefined,
    returns: returnProblem(log),
    starter: starterProblem(log, planned),
    size:
      files.length > MOST_FILES || files.length === 0
        ? `it changes ${files.length} files, and ${files.length === 0 ? "at least one is expected" : `${MOST_FILES} is the most`}`
        : undefined,
  };
  const facts = Object.entries(why).map(([fact, no]) => ({ fact, holds: no === undefined, ...(no && { why: no }) }));
  return {
    asks: facts.some(({ holds }) => !holds),
    why: facts.find(({ holds }) => !holds)?.why ?? null,
    facts,
    findings: findings.length,
    commit: head,
    fileCount: files.length,
    files: files.slice(0, MOST_FILES),
  };
}

const unread = (why) => ({ asks: true, why, facts: [], findings: 0, commit: null, fileCount: 0, files: [] });
const OFF = "the rule is turned off (SHIP_UNASKED in factory/factory.yaml)";

/** What holds now. `on` is given by the stage; anything else goes by what that stage recorded. */
function look(env, on) {
  try {
    const { OFS_TASK_ID: id = "" } = env;
    if (!/^t-[a-z0-9]+$/.test(id)) throw new Error("OFS_TASK_ID names no task");
    const log = logOf(id);
    const start = queueStart(log);
    const planned = { id, history: start && historyOf(start.key) };
    const found = factsOf(log, changeOf(env.OFS_TASK_BASE), planned);
    const at = lastOutputs(log, STAGE);
    const recorded = at > lastOutputs(log, "deliver") ? outputsOf(log[at]).on : undefined;
    if (on === undefined && recorded === undefined) return unread("its facts were not recorded");
    const is = on ?? recorded === true;
    return { on: is, ...found, ...(!is && { asks: true, why: OFF }) };
  } catch (error) {
    return { on: on ?? false, ...unread(`its facts could not be read: ${plain(error.message, 300)}`) };
  }
}

const lineOf = ({ asks, why }) => (asks ? `${LINE}${why}` : null);

// ---- The list ----

/** What landed unasked since `from`, newest first. `readLog` reads the events of a task. */
export function listOf(tasks, readLog, from) {
  return tasks
    .filter(({ updatedAt }) => Date.parse(updatedAt) >= from)
    .flatMap((task) => {
      const log = readLog(task.id);
      return log.flatMap((event, at) => {
        const { result, commit } = outputsOf(event);
        if (event.type !== "output.accepted" || event.stage !== "land" || result !== "merged") return [];
        const before = log.slice(0, at);
        const gate = before.findLast(({ type, payload }) => type === "gate.evaluated" && payload.gate === "ship");
        const facts = outputsOf(before[lastOutputs(before, STAGE)]);
        // A landing from before the facts were recorded has none to show.
        if (gate?.payload.open !== false || facts.facts === undefined || Date.parse(event.time) < from) return [];
        const { id, ticket = null, name = null } = task;
        return [{ at: event.time, task: id, ticket, name, landed: commit, ...facts }];
      });
    })
    .toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

function landedText(one) {
  const held = one.facts.filter(({ holds }) => holds).map(({ fact }) => fact);
  const who = [one.ticket, one.task].filter(Boolean).join(" ");
  return [
    `${one.at.slice(0, 16).replace("T", " ")}  ${who}${one.name ? `  ${plain(one.name, 100)}` : ""}`,
    `  ${one.asks ? "by its files alone, or as the revert of a landing" : "on its review"}; commit ${one.landed?.slice(0, 12) ?? "not recorded"}`,
    `  held: ${held.join(", ") || "none"}`,
    ...(one.why ? [`  not: ${one.why}`] : []),
    `  findings of the review: ${one.findings}`,
    `  files (${one.fileCount}): ${one.files.join(", ")}`,
  ].join("\n");
}

export function listText(landed, days) {
  const head = `${landed.length} ${landed.length === 1 ? "change" : "changes"} landed unasked in the last ${days} days`;
  return [head, ...landed.map(landedText)].join("\n\n");
}

// ---- The runs ----

function list({ days: said, json }) {
  const days = Number(said);
  if (!(days > 0)) throw new Error("--days takes a number of days above 0");
  const landed = listOf(JSON.parse(ofs(`tasks --factory ${FACTORY}`)), logOf, Date.now() - days * DAY_MS);
  process.stdout.write(`${json ? JSON.stringify({ days, landed }, null, 2) : listText(landed, days)}\n`);
}

function record(env) {
  if (!env.OFS_OUTPUTS_FILE) throw new Error("OFS_OUTPUTS_FILE is not set; run this as the command of a command stage");
  const found = look(env, env.SHIP_UNASKED === "on");
  const line = lineOf(found);
  writeFileSync(env.OFS_OUTPUTS_FILE, JSON.stringify({ ...found, line }));
  process.stdout.write(`ship: ${line ?? "every fact holds"}\n`);
}

const script = process.argv[1];
if (script && import.meta.url === pathToFileURL(realpathSync(script)).href) {
  // A commit is what its id says, whatever this checkout would put in its place.
  process.env.GIT_NO_REPLACE_OBJECTS = "1";
  try {
    const { values } = parseArgs({
      options: {
        record: { type: "boolean" },
        why: { type: "boolean" },
        list: { type: "boolean" },
        days: { type: "string", default: "7" },
        json: { type: "boolean" },
      },
    });
    if (values.list) list(values);
    else if (values.record) record(process.env);
    else {
      const found = look(process.env);
      if (values.why) process.stdout.write(`${lineOf(found) ?? ""}\n`);
      else {
        process.stdout.write(`${JSON.stringify(found, null, 2)}\n`);
        process.exitCode = found.asks ? 1 : 0;
      }
    }
  } catch (error) {
    process.stderr.write(`ship: ${error.message}\n`);
    process.exitCode = 1;
  }
}
