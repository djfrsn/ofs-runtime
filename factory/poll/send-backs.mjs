// What an implementer could have caught earlier (docs/improve.md, "What the landing sent back"): each
// change that the landing sent back and each repair of main that ended becomes one finding. It is the
// command of the automation `send-backs` and of the two stages its task passes, and it lists what was
// found. Nothing acts on a finding.
//
//   node poll/send-backs.mjs --since <day>            the poll: the next batch as one item, or nothing
//   node factory/poll/send-backs.mjs --check          the check of the stage `send_backs`: exit code 1,
//                                                     with what is wrong, until each item has one answer
//   node factory/poll/send-backs.mjs --record         the stage `send_backs_record`: writes the findings
//   node factory/poll/send-backs.mjs --list [--days <n>] [--json]
//                                                     what was found in the last n days (7), by cause
//
// All it says is read from the logs of the tasks. What was handed on stands in the requests of the
// tasks that this automation started, one line for each item, so an item is never in two of them, and a
// look that is stopped has lost nothing. What a look read is kept, so that the next one reads only the
// logs that changed; that file can be deleted without harm (`keptFor` in findings.mjs). A batch waits
// until it holds enough, or until its oldest item has waited a day.
import { realpathSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { plain } from "../land/queue.mjs";
import { DAY_MS, ENDED, FACTORY, keptFor, logOf, ofs } from "./findings.mjs";

const AUTOMATION = "send-backs";
const JUDGES = "send_backs";
const RECORDS = "send_backs_record";
const REPAIRS = "self-healing";
const HOUR_MS = 3_600_000;
/** So many are enough to start at once. */
const ENOUGH = 3;
/** Most items of one batch; the next look goes on with the rest. */
const MOST = 10;
const OUTPUT = 1000;
const COMMANDS = 30;
const COMMAND = 400;
const NAMES = 10;
const NOT_RECORDED = "not recorded";
const ENDS = new Set(["task.completed", "task.failed", "task.cancelled"]);
const COMMIT = /^[0-9a-f]{7,64}$/;

const accepted = (stage) => (event) => event.type === "output.accepted" && event.stage === stage;
const isDelivery = accepted("deliver");
const isLanding = accepted("land");
const outputsOf = (event) => event?.payload.outputs ?? {};
const ticketOf = (task) => task?.ticket ?? null;

// ---- What is copied from the logs ----

/** The text a command line hands to a program (`<<'END'` to `END`), after the rest of its first line. */
const HANDED = /(?<!<)<<-?[ \t]*(["']?)(\w+)\1([^\n]*)\n(?:.*?\n)??[ \t]*\2(?=\n|$)/gs;
/** Quoted text, an escaped sign, a comment, a redirection with `&`, what ends a command, anything else. */
const PIECES =
  /'[^']*'|"(?:\\.|[^"\\])*"|\\.|(?<=^|[\s;])#[^\n]*|[<>]&|&>|[;\n|&()]|[^'"\;\n|&()#<>]+|./gs;
/** What may stand before the program: a word of the shell, a variable, a limit of time. */
const BEFORE =
  /^(?:(?:do|then|else|if|while|until|time|exec|env|nohup|!|\{|timeout\s+\S+|\w+=(?:"[^"]*"|'[^']*'|[^\s"'])*)\s+)+/;
const RUNS = /^(?:npx\s+(?:-\S+\s+)*)?(?:\S*\/)?vitest(?=\s|$)|^npm\s(?:.*\s)?(?:run|test)\b/s;
/** A program that runs the command it is given, and a test command in what it was given. */
const RUNNER = /^(?:ofs\s+exec|(?:ba|z)?sh\s+-\w*c|xargs)\s/;
const GIVEN = /[\s"'/]vitest(?=[\s"']|$)|[\s"']npm\s(?:.*\s)?(?:run|test)\b/s;

/** The commands of a command line, one by one: what is quoted or handed to a program is none. */
function commandsIn(line) {
  const commands = [""];
  for (const [piece] of line.replaceAll(HANDED, "$3\n").matchAll(PIECES)) {
    if (/^[;\n|&()]$/.test(piece)) commands.push("");
    else if (!piece.startsWith("#")) commands[commands.length - 1] += piece;
  }
  return commands.map((command) => command.trim());
}

/** Those that run tests or a script of npm; one that only names them does not. */
const testsIn = (line = "") =>
  commandsIn(line)
    .filter((command) => {
      const said = command.replace(BEFORE, "");
      return RUNS.test(said) || (RUNNER.test(said) && GIVEN.test(said));
    })
    .map((command) => plain(command, COMMAND));

/**
 * The test commands of the implementer's last turn before the event at `before`. The runtime logs each
 * call that an agent asked permission for right after its turn, with the command. A turn that made calls
 * and has none in the log is of an agent that does not ask.
 */
export function ranBefore(log, before) {
  const turn = log.findLastIndex(
    ({ type, stage, payload }, at) =>
      at < before && type === "turn.completed" && stage === "implement" && payload.kind === "stage",
  );
  if (turn === -1) return NOT_RECORDED;
  const next = log.findIndex(({ type }, at) => at > turn && type === "turn.started");
  const calls = log
    .slice(turn + 1, next === -1 ? undefined : next)
    .filter(({ type, stage }) => type === "permission.decided" && stage === "implement");
  if (calls.length === 0 && log[turn].payload.toolCalls !== 0) return NOT_RECORDED;
  const ran = calls
    .filter(({ payload }) => payload.decision === "allowed")
    .flatMap(({ payload }) => testsIn(payload.command));
  return [...new Set(ran)].slice(-COMMANDS);
}

/** From the event at `from` to the next delivery, or the task's end without one: how long, and its cost. */
export function roundOf(log, from) {
  const after = log.slice(from + 1);
  const at = after.findIndex((event) => isDelivery(event) || ENDS.has(event.type));
  if (at === -1) return { until: "open", minutes: null, costUsd: null };
  const costs = after
    .slice(0, at + 1)
    .filter(({ type }) => type === "turn.completed")
    .flatMap(({ payload }) => payload.usage?.costUsd ?? []);
  const took = Date.parse(after[at].time) - Date.parse(log[from].time);
  return {
    until: isDelivery(after[at]) ? "delivery" : "end",
    minutes: Math.round(took / 60_000),
    costUsd: costs.length === 0 ? null : Number(costs.reduce((sum, one) => sum + one, 0).toFixed(2)),
  };
}

/** The names in the last sentence of `land/recheck.mjs`, which ends the reason of a broken landing. */
export function failedIn(reason) {
  const tests = /recheck: run alone, these failed: (.+)$/.exec(reason)?.[1];
  if (tests !== undefined) return tests.split(", ").slice(0, NAMES);
  const [, script, before, after] =
    /recheck: (npm run \S+)(?: in (\S+))? failed(?: in (\S+))?/.exec(reason) ?? [];
  if (script === undefined) return ["the landing check"];
  const dir = before ?? after ?? ".";
  return [dir === "." ? script : `${script} (${dir})`];
}

/** The output in the reason of a broken landing, without what is left of its colours. */
const printedIn = (reason) =>
  plain(
    reason
      .replace(/^.*?The end of (?:the output|the check's output): /s, "")
      .replaceAll(/\[\d+(?:;\d+)*m/g, ""),
    OUTPUT,
  );

/** The changes of a task that the landing sent back. */
function sentBack(task, log) {
  return log.flatMap((event, at) => {
    const { result, reason = "" } = outputsOf(event);
    if (!isLanding(event) || result !== "broken") return [];
    const pushed = log.findLast(({ type }, n) => n < at && type === "deliver.pushed");
    const commit = pushed?.payload.commit ?? null;
    const main = / on main at ([0-9a-f]{7,64})/.exec(reason)?.[1];
    return {
      id: event.id,
      caught: "landing",
      at: event.time,
      task: task.id,
      ticket: ticketOf(task),
      commit,
      failed: failedIn(reason),
      output: printedIn(reason),
      ran: ranBefore(log, at),
      round: roundOf(log, at),
      ...(COMMIT.test(commit) && main !== undefined
        ? { stat: `git diff --stat ${main}...${commit}` }
        : {}),
    };
  });
}

/** What failed on main, as the repair that ended says it. */
function failedOnMain(mends, end) {
  // Before 2026-12-26 a repair named the jobs that failed and no test.
  const { facts, jobs = facts?.jobs ?? [], flaky = jobs, reason } = outputsOf(mends[0]);
  const failures = facts?.failures ?? [];
  const names = failures.length > 0 ? failures.map(({ name, system }) => `${name} (${system})`) : flaky;
  const errors = failures.map(({ error }) => error).filter(Boolean);
  return {
    failed: names.length === 0 ? [NOT_RECORDED] : names.slice(0, NAMES).map((name) => plain(name, 300)),
    output: plain([...errors, reason ?? end.payload.reason].join(" | "), OUTPUT),
  };
}

/** A repair of main that ended. The change is the landing that brought the failure, when it is known. */
function repaired(task, log, { tasks, readLog }) {
  const end = log.find(({ type }) => ENDS.has(type));
  if (task.trigger?.automation !== REPAIRS || !ENDED.has(task.status) || end === undefined) return [];
  const mends = log.filter(accepted("mend"));
  const landing = mends.map((mend) => outputsOf(mend).facts?.landing).find(Boolean);
  const change = tasks.find(({ id }) => id === landing?.task);
  const changeLog = change === undefined ? [] : readLog(change.id);
  const landed = changeLog.findIndex((one) => isLanding(one) && outputsOf(one).commit === landing.sha);
  return [
    {
      id: task.id,
      caught: "main",
      at: end.time,
      task: landing?.task ?? null,
      ticket: ticketOf(change),
      commit: landing?.sha ?? null,
      repair: task.id,
      flaky: mends.some((mend) => outputsOf(mend).result === "flaky"),
      result: outputsOf(mends.at(-1)).result ?? task.status,
      ...failedOnMain(mends, end),
      ran: ranBefore(changeLog, landed === -1 ? changeLog.length : landed),
      round: roundOf(log, 0),
      ...(COMMIT.test(landing?.sha) ? { stat: `git show --stat --format=%s ${landing.sha}` } : {}),
    },
  ];
}

/**
 * Where a failure is caught after the implementer's turn. Each gives the items of one task. What QA or
 * a person's own testing (UAT) finds after the merge is to be the third, `foundInUse`, and is not built.
 */
const SOURCES = [sentBack, repaired];

// ---- The batch ----

/** The items in a request of this automation: each is one line of JSON. */
export const itemsOf = (request) =>
  request
    .split("\n")
    .filter((line) => line.startsWith('{"id":'))
    .map((line) => JSON.parse(line));

/**
 * The next batch as an item, or why there is none. `tasks` are the factory's and `logOf` reads the
 * events of one; `found` may know already what is in it (`keptFor` in findings.mjs).
 */
export function batchOf(tasks, readLog, { now, since, found = (_, read) => read() }) {
  const mine = tasks.filter(({ trigger }) => trigger?.automation === AUTOMATION);
  const open = mine.find(({ status }) => !ENDED.has(status));
  if (open !== undefined) return { why: `${open.id} is still at the last batch` };
  const before = mine.flatMap(({ request }) => itemsOf(request));
  const known = new Set(before.map(({ id }) => id));
  // A batch takes the oldest first, so what is left is newer, but for what happened during the look
  // that made it: an hour is far more than a look may take.
  const from = Math.max(since, ...before.map(({ at }) => Date.parse(at) - HOUR_MS));
  const read = (task) => {
    const log = readLog(task.id);
    return SOURCES.flatMap((source) => source(task, log, { tasks, readLog }));
  };
  const batch = tasks
    .filter(({ updatedAt }) => Date.parse(updatedAt) >= from)
    .flatMap((task) => found(task, () => read(task)))
    .filter(({ id, at }) => !known.has(id) && Date.parse(at) >= since)
    .toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .slice(0, MOST);
  if (batch.length === 0) return { why: "nothing was sent back" };
  if (batch.length < ENOUGH && now - Date.parse(batch[0].at) < DAY_MS)
    return { why: `${batch.length} sent back, which wait for more, for a day at most` };
  const last = batch.at(-1);
  return {
    item: {
      key: `${last.at} ${last.id}`,
      ticket: "X-sent-back",
      title: "What could have been caught before the landing",
      request: [
        `${batch.length} ${batch.length === 1 ? "failure" : "failures"} that came after the implementer's turn, one on each line:`,
        batch.map((one) => JSON.stringify(one)).join("\n"),
      ].join("\n\n"),
      criteria: [
        "Given each failure of the request, when the task has ended, then one finding is recorded for it, with its cause and what would have caught it earlier.",
      ],
    },
  };
}

// ---- The stages ----

/** What is wrong with the answers for `items`: each is to have exactly one. */
export function wrongWith(items, answers) {
  const ids = new Set(items.map(({ id }) => id));
  const count = Map.groupBy(answers, ({ id }) => id);
  return [
    ...items.filter(({ id }) => !count.has(id)).map(({ id }) => `${id} has no answer`),
    ...[...count].filter(([id]) => !ids.has(id)).map(([id]) => `${id} is no item of the request`),
    ...[...count].filter(([id, all]) => ids.has(id) && all.length > 1).map(([id]) => `${id} has more than one answer`),
  ];
}

/** What the script copied and what the model said, as one finding for each item. */
export function findingsOf(items, answers) {
  const wrong = wrongWith(items, answers);
  if (wrong.length > 0) throw new Error(wrong.join("; "));
  return items.map(({ stat: _, ...item }) => {
    const { cause, earlier, belongs } = answers.find(({ id }) => id === item.id);
    return { ...item, cause, earlier: plain(earlier, 500), belongs };
  });
}

/** The log of the task this command runs for, and the items of its request. */
function ownTask(env) {
  const { OFS_TASK_ID: id = "" } = env;
  if (!/^t-[a-z0-9]+$/.test(id)) throw new Error("OFS_TASK_ID names no task: this is a command of its stages");
  const log = logOf(id);
  return { log, items: itemsOf(log.find(({ type }) => type === "task.created").payload.request) };
}

function check(env) {
  const { log, items } = ownTask(env);
  // A check is not given the outputs it judges: the step before it left them in the log.
  const { outputs } = log.findLast(
    ({ type, payload }) => type === "step.committed" && payload.position.phase.kind === "checks",
  ).payload.position.phase;
  const wrong = wrongWith(items, outputs.findings);
  if (wrong.length === 0) return;
  process.stdout.write(`Give exactly one answer for each item: ${wrong.join("; ")}.\n`);
  process.exitCode = 1;
}

function record(env) {
  if (!env.OFS_OUTPUTS_FILE)
    throw new Error("OFS_OUTPUTS_FILE is not set; run this as the command of a command stage");
  const { log, items } = ownTask(env);
  const findings = findingsOf(items, outputsOf(log.findLast(accepted(JUDGES))).findings ?? []);
  writeFileSync(env.OFS_OUTPUTS_FILE, JSON.stringify({ findings }));
  process.stdout.write(`send-backs: ${findings.length} recorded\n`);
}

// ---- The list ----

/**
 * The findings since `from`, grouped by cause, the most frequent first. A round that was under way when
 * its finding was recorded is read again from the log of its task.
 */
export function listOf(tasks, readLog, from) {
  const now = (finding) => {
    if (finding.round.until !== "open" || !tasks.some(({ id }) => id === finding.task)) return finding;
    const log = readLog(finding.task);
    const at = log.findIndex(({ id }) => id === finding.id);
    return at === -1 ? finding : { ...finding, round: roundOf(log, at) };
  };
  const findings = tasks
    .filter(({ trigger, status }) => trigger?.automation === AUTOMATION && status === "completed")
    .flatMap(({ id }) => outputsOf(readLog(id).findLast(accepted(RECORDS))).findings ?? [])
    .filter(({ at }) => Date.parse(at) >= from)
    .toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .map(now);
  const causes = [...Map.groupBy(findings, ({ cause }) => cause)]
    .map(([cause, all]) => ({ cause, count: all.length, findings: all }))
    .toSorted((a, b) => b.count - a.count || a.cause.localeCompare(b.cause));
  return { total: findings.length, causes };
}

function roundText({ until, minutes, costUsd }) {
  if (until === "open") return "not delivered again yet";
  const cost = costUsd === null ? "cost not reported" : `$${costUsd.toFixed(2)}`;
  return `${minutes} minutes to ${until === "end" ? "the task's end" : "the next delivery"}, ${cost}`;
}

function findingText(one) {
  const who = [one.ticket, one.task].filter(Boolean).join(" ") || "no change known";
  const ran = Array.isArray(one.ran) ? one.ran.join(" ; ") || "no test" : one.ran;
  return [
    `  ${one.at.slice(0, 16).replace("T", " ")}  ${who}, caught at ${one.caught}${one.repair ? ` (repair ${one.repair}${one.flaky ? ", flaky" : ""})` : ""}`,
    `    failed: ${one.failed.join(", ")}`,
    `    earlier (${one.belongs}): ${one.earlier}`,
    `    ran: ${ran}`,
    `    ${roundText(one.round)}`,
  ].join("\n");
}

export function listText({ total, causes }, days) {
  const head = `${total} ${total === 1 ? "finding" : "findings"} in the last ${days} days`;
  return [
    head,
    ...causes.map(({ cause, count, findings }) => `${cause}: ${count}\n${findings.map(findingText).join("\n")}`),
  ].join("\n\n");
}

// ---- The runs ----

const tasksNow = () => JSON.parse(ofs(`tasks --factory ${FACTORY}`));

function list({ days: said, json }) {
  const days = Number(said);
  if (!(days > 0)) throw new Error("--days takes a number of days above 0");
  const found = listOf(tasksNow(), logOf, Date.now() - days * 24 * HOUR_MS);
  process.stdout.write(`${json ? JSON.stringify({ days, ...found }, null, 2) : listText(found, days)}\n`);
}

function poll(day) {
  const since = Date.parse(day ?? "");
  if (Number.isNaN(since)) throw new Error("--since takes a day, such as 2026-01-31");
  const kept = keptFor(AUTOMATION, import.meta.url);
  const { item, why } = batchOf(tasksNow(), logOf, { now: Date.now(), since, found: kept.found });
  kept.save();
  if (item === undefined) process.stderr.write(`send-backs: ${why}\n`);
  else process.stdout.write(`${JSON.stringify(item)}\n`);
}

const script = process.argv[1];
if (script && import.meta.url === pathToFileURL(realpathSync(script)).href) {
  try {
    const { values } = parseArgs({
      options: {
        since: { type: "string" },
        check: { type: "boolean" },
        record: { type: "boolean" },
        list: { type: "boolean" },
        days: { type: "string", default: "7" },
        json: { type: "boolean" },
      },
    });
    if (values.check) check(process.env);
    else if (values.record) record(process.env);
    else if (values.list) list(values);
    else poll(values.since);
  } catch (error) {
    process.stderr.write(`send-backs: ${error.message}\n`);
    process.exitCode = 1;
  }
}
