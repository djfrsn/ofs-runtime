/** The work of `ofs show`; `src/cli/commands/show.ts` declares the command. */
import { assessmentText, voteText } from "../../autonomy/text.js";
import { nothingText } from "../../deliver/state.js";
import { actorText } from "../../exec/actor.js";
import {
  approvalText,
  criteriaChangeText,
  doneByText,
} from "../../exec/answerer.js";
import { effortText } from "../../exec/effort.js";
import { shortDigest } from "../../exec/factory-digest.js";
import { factorySourceText } from "../../exec/factory-source-types.js";
import { findingsText } from "../../exec/findings.js";
import { interventionBy, interventionText } from "../../exec/intervened.js";
import { refusalsText } from "../../exec/refusals.js";
import { targetText } from "../../exec/run-to.js";
import { TERMINAL_STATUSES } from "../../exec/store.js";
import {
  costTotalsText,
  turnEffortLine,
  turnEffortsText,
} from "../../exec/turn-cost.js";
import {
  getTask,
  readTaskTimes,
  withTaskDecisions,
  type TaskDetail,
} from "../../runtime/read.js";
import { locateTask } from "../../runtime/records.js";
import * as folders from "../../runtime/scratch.js";
import { agentTimeText } from "../../model/agent-time.js";
import type { TaskTimes } from "../../exec/times.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { nearMatchLines, resolutionLine } from "../resolution-line.js";
import {
  formatGate,
  formatRepositories,
  json,
  withRuntime,
} from "../shared.js";
import { taskIdOf } from "../task-ref.js";
import { renderTaskTimes, type TimesTextOptions } from "./show-times.js";

export interface ShowFlags {
  json?: boolean;
  /** Print where the task's time went instead of the task (`show-times.ts`). */
  times?: boolean;
  /** With `--times`: print every command whole instead of cut to one line that fits. */
  wide?: boolean;
}

/** The short digest of the factory the task runs under, and whether a change waits. */
function factoryLine(t: TaskDetail): string {
  if (t.factoryDigest === undefined)
    return "none recorded yet (a task created before 0.2.3; the next run records it)";
  const change = t.holds?.find((h) => h.kind === "factory-changed");
  return `${shortDigest(t.factoryDigest)}${change?.to === undefined ? "" : `; a change to ${shortDigest(change.to)} waits to be accepted (ofs accept ${t.id})`}`;
}

/** Who attached a document: its actor when the log names one, else what its `by` says. */
function attachedBy(d: TaskDetail["documents"][number]): string {
  if (d.actor !== undefined) return actorText(d.actor);
  return d.by.kind === "person"
    ? "a person"
    : `stage ${d.by.stage} visit ${d.by.visit}`;
}

/** The task's documents, one per line under a title; nothing when it has none. */
function documentLines(documents: TaskDetail["documents"]): string {
  if (documents.length === 0) return "";
  const lines = documents.map(
    (d) =>
      `    ${d.name} (${d.kind}, ${d.size} bytes, version ${d.version}, by ${attachedBy(d)}): ${d.title}\n`,
  );
  return `  documents:\n${lines.join("")}`;
}

/** What a command stage listed and could not attach, and why; nothing when there is nothing. */
function leftOutLines(leftOut: TaskDetail["documentsLeftOut"]): string {
  if (leftOut === undefined) return "";
  const lines = leftOut.map(
    (d) => `    ${d.path} (stage ${d.stage} visit ${d.visit}): ${d.reason}\n`,
  );
  return `  documents not attached:\n${lines.join("")}`;
}

/**
 * The documents the last delivery published on the pull request, one per line, and the ones it
 * left out with the reason (docs/delivery.md). Nothing when the stage publishes none.
 */
function artifactLines(artifacts: TaskDetail["artifacts"]): string {
  if (artifacts === undefined || artifacts.length === 0) return "";
  const lines = artifacts.map((a) =>
    a.result === undefined
      ? `    not published: ${a.name} (${a.kind}, ${a.bytes} bytes, ${a.cause}): ${a.reason}\n`
      : `    ${a.name} (${a.kind}, ${a.type}, ${a.bytes} bytes, ${a.result})\n`,
  );
  return `  artifacts:\n${lines.join("")}`;
}

/**
 * The pull request the runtime delivered and the stack it is in, or nothing when it delivered
 * none. The task a task is on top of is its own line, whether it has delivered yet or not
 * (docs/delivery.md).
 */
function deliveryLine(t: TaskDetail): string {
  const onto =
    t.onto === undefined
      ? ""
      : `  on top of: task ${t.onto.task} (branch ${t.onto.branch})\n`;
  const d = t.delivery;
  if (d === undefined) return onto;
  const draft = d.draft ? "draft" : "ready";
  const stack =
    t.stack === undefined
      ? "  stack: none\n"
      : `  stack: ${t.stack.urls.length} pull requests, bottom to top${t.stack.stack === undefined ? "" : ` (${t.stack.stack})`}\n${t.stack.urls.map((url) => `    ${url}\n`).join("")}`;
  return `${onto}  pull request: ${d.url} (#${d.number}, ${d.head} into ${d.base}, ${draft}, ${d.action} at ${d.at})\n${stack}${artifactLines(t.artifacts)}`;
}

/**
 * What the task's agent turns cost: reported, estimated or not reported, never a zero for a cost
 * nobody stated (docs/events.md). Empty for a task with no agent turn at all.
 */
function costLine(t: TaskDetail): string {
  if (t.cost === undefined || t.cost.turns === 0) return "";
  return `  cost: ${costTotalsText(t.cost)}\n`;
}

/**
 * How long the task's agent turns took together, with the time from its start to its end beside
 * it. Empty for a task with no agent turn at all, as the cost is.
 */
function agentTimeLine(t: TaskDetail): string {
  if (t.agentTime === undefined || t.agentTime.turns === 0) return "";
  const elapsed = {
    ms: t.durationMs ?? 0,
    ended: TERMINAL_STATUSES.includes(t.status),
  };
  return `  agent time: ${agentTimeText(t.agentTime, elapsed)}\n`;
}

/**
 * `--times`: where the task's time went, in place of the task (`show-times.ts`). The task is
 * named by the id its record carries, also when a person named it by its ticket key.
 */
function printTimes(
  io: CliIO,
  times: TaskTimes & { taskId: string; ticket?: string },
  opts: ShowFlags,
): number {
  if (opts.json === true) {
    json(io, times);
    return EXIT.ok;
  }
  const text: TimesTextOptions = { wide: opts.wide === true };
  if (times.ticket !== undefined) text.ticket = times.ticket;
  io.stdout(renderTaskTimes(times.taskId, times, text));
  return EXIT.ok;
}

/** A task and its recorded decisions as text; `decisions.ts` is loaded only for a task that has any. */
type Shown = TaskDetail & folders.WithScratch & { decisionsText: string };

async function shown(
  runtime: Parameters<typeof getTask>[0],
  named: string,
  home: string,
): Promise<Shown> {
  const task = await withTaskDecisions(runtime, getTask(runtime, named));
  folders.noteScratch(task, locateTask(runtime, task.id).store);
  // A running task may wait for the machine's work pool; read only for one that runs.
  if (task.status === "running" && task.waiting === undefined) {
    const { poolWaits } = await import("../../runtime/work-status.js");
    const waiting = poolWaits(home).get(task.id);
    if (waiting !== undefined) task.waiting = waiting;
  }
  if (task.decisions === undefined) return { ...task, decisionsText: "" };
  const { shownDecisions } = await import("../../exec/decisions.js");
  return { ...task, decisionsText: shownDecisions(task.decisions) };
}

export function showAction(
  context: CliContext,
  taskId: string,
  opts: ShowFlags,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    // A task id, or a ticket key of the factory the current directory chooses (403).
    const named = await taskIdOf(runtime, taskId, runtime);
    return opts.times
      ? printTimes(io, readTaskTimes(runtime, named), opts)
      : printTask(
          io,
          await shown(runtime, named, runtime.home),
          opts.json === true,
        );
  });
}

/**
 * The reasoning level the task asked for, when it asked for one. What the task asked for, not
 * what a turn used: a level the agent resolved itself is in the log.
 */
function effortLine(t: TaskDetail): string {
  return t.effort === undefined ? "" : `  effort: ${effortText(t.effort)}\n`;
}

/**
 * The reasoning levels the agents reported for the task's turns (`turn-cost.ts`), apart from
 * the `effort` line of what the task asked for: counted on one line, then each turn in log
 * order, so a level that changed shows where it changed. Nothing before a turn ends.
 */
function reportedEffortLines(t: TaskDetail): string {
  const turns = t.reportedEffort ?? [];
  if (turns.length === 0) return "";
  const each = turns.map((turn) => `    ${turnEffortLine(turn)}\n`).join("");
  return `  reported effort: ${turnEffortsText(turns)}\n${each}`;
}

/** The automation that started the task, and the item, the due time or the request it was for. */
function triggerLine(t: TaskDetail): string {
  if (t.trigger === undefined) return "";
  const { automation, key, by, claimant, after } = t.trigger;
  if (by === "schedule")
    return `  started by: automation ${automation}, its schedule due ${key}\n`;
  if (by === "asked")
    return `  started by: automation ${automation}, asked for ${key}\n`;
  const claimed = claimant === undefined ? "" : `, claimed as ${claimant}`;
  const expired =
    after?.expired === undefined
      ? ""
      : `, whose claim ran out ${after.expired}`;
  const taken =
    after === undefined ? "" : `, taken over from ${after.by}${expired}`;
  return `  started by: automation ${automation}, item ${JSON.stringify(key)}${claimed}${taken}\n${urgentLine(t)}`;
}

/** That the task goes first, and which automation said so; nothing once it has finished. */
function urgentLine(t: TaskDetail): string {
  return t.trigger?.urgent !== true || TERMINAL_STATUSES.includes(t.status)
    ? ""
    : `  goes first: for a run slot and in the work pool (x-ofs.poll.urgent of automation ${t.trigger.automation})\n`;
}

/** Who created the task (docs/events.md); nothing for a log that does not say. */
function createdByLine(t: TaskDetail): string {
  return t.createdBy === undefined
    ? ""
    : `  created by: ${actorText(t.createdBy)}\n`;
}

/** The acceptance criteria in force, one per line under their id, and the answer that changed them. */
function criteriaLines(t: TaskDetail): string {
  const criteria = t.criteria ?? [];
  if (criteria.length === 0) return proposalLines(t);
  const each = criteria.map(
    (c) => `    ${c.id}: ${c.text.split("\n").join("\n      ")}\n`,
  );
  const changed =
    t.criteriaChange === undefined
      ? ""
      : ` (${criteriaChangeText(t.criteriaChange)})`;
  return `  acceptance criteria${changed}:\n${each.join("")}${criteriaChanges(t)}`;
}

/** The criteria a worker proposed that wait at their gate, or that it could not propose. */
function proposalLines(t: TaskDetail): string {
  const offer = t.criteriaProposal;
  if (offer?.waiting !== true) return "";
  const each = offer.criteria.map((c) => `    ${c.id}: ${firstLine(c.text)}\n`);
  const none =
    offer.problem === undefined
      ? ""
      : `    none: ${firstLine(offer.problem)}\n`;
  return `  proposed criteria (by ${offer.by}, not in force until gate ${offer.gate} is answered):\n${each.join("")}${none}${criteriaChanges(t)}`;
}

/** What proposals and answers at gates did to single criteria, oldest first: one line per change. */
function criteriaChanges(t: TaskDetail): string {
  const lines = (t.criteriaHistory ?? []).flatMap((c) =>
    c.steps
      .filter((step) => step.by !== undefined)
      .map((step) => {
        const at = step.at === undefined ? "" : ` at ${step.at}`;
        const was = step.what === "removed" ? `: ${firstLine(c.text)}` : "";
        const gate = step.gate === undefined ? "" : ` at gate ${step.gate}`;
        return {
          at: step.at ?? "",
          line: `    ${c.id} ${step.what}${gate} by ${step.by}${at}${was}\n`,
        };
      }),
  );
  if (lines.length === 0) return "";
  // Steps are oldest first within a criterion; the list is by time across them, stably.
  lines.sort((a, b) => a.at.localeCompare(b.at));
  return `  criteria changes:\n${lines.map((l) => l.line).join("")}`;
}

/** The first line of a text, for a line that names it. */
function firstLine(text: string): string {
  return text.split("\n")[0] ?? "";
}

/** The name and the ticket a person gave the task (`ofs run --name`, `--ticket`), when they did. */
function labelLines(t: TaskDetail): string {
  const name = t.name === undefined ? "" : `  name: ${t.name}\n`;
  return t.ticket === undefined ? name : `${name}  ticket: ${t.ticket}\n`;
}

/**
 * How far the task runs (`ofs answer --to`), who said so, whether it is stopped there, and the
 * gates that answer gave on the way: none of those was a person's own answer at that gate.
 */
function runToLines(t: TaskDetail): string {
  const { runTo } = t;
  if (runTo === undefined) return "";
  const { to, approval, by, at, stopped, answered } = runTo;
  const who = runTo.actor === undefined ? by : actorText(runTo.actor);
  const now =
    stopped === undefined
      ? ""
      : `; stopped at ${targetText(stopped.at)}, after stage ${stopped.stage}`;
  const lines = answered.map(
    (g) =>
      `    gate ${g.gate} of stage ${g.stage} (${g.gateId}) answered ${g.choice ?? ""} by ${approvalText(approval)}\n`,
  );
  return `  runs to: ${targetText(to)} (said at gate ${approval.gate} by ${who} at ${at})${now}\n${lines.join("")}`;
}

/** What was done to the task from outside the factory, oldest first: when, by whom and what. */
function interventionLines(t: TaskDetail): string {
  const lines = (t.interventions ?? []).map((i) => {
    const text =
      i.text === undefined ? "" : `: ${i.text.split("\n").join("\n      ")}`;
    return `    ${i.at} ${interventionBy(i)}: ${interventionText(i)}${text}\n`;
  });
  return lines.length === 0
    ? ""
    : `  done from outside the factory:\n${lines.join("")}`;
}

/** The retries and cancels a delegate gave, oldest first: when, by whom, for whom and why. */
function delegatedLines(t: TaskDetail): string {
  const lines = (t.delegated ?? []).map((act) => {
    const what = act.command === "retry" ? "retried" : "cancelled";
    const text =
      act.text === undefined
        ? ""
        : `: ${act.text.split("\n").join("\n      ")}`;
    return `    ${act.at} ${what} by ${doneByText(act)}${text}\n`;
  });
  return lines.length === 0 ? "" : `  done by a delegate:\n${lines.join("")}`;
}

/** Whether a person's message was delivered, for the line under it. */
function deliveryState(
  t: TaskDetail,
  message: { deliveredAt?: string; duringTurn?: true },
): string {
  if (message.duringTurn === true)
    return `delivered during the turn, at ${message.deliveredAt}`;
  if (message.deliveredAt !== undefined)
    return `delivered with the turn that ended at ${message.deliveredAt}`;
  return TERMINAL_STATUSES.includes(t.status)
    ? `not delivered: the task is ${t.status}`
    : "not delivered yet: it goes into this worker's running turn where its agent can take it, else with its next prompt, and counts as delivered when that turn ends";
}

/**
 * The conversations a person wrote into (`ofs say`), each under its worker's name: the messages
 * word for word and one line per turn. Nothing for a task nobody wrote to.
 */
function threadLines(t: TaskDetail): string {
  const conversations = new Map<string, string[]>();
  for (const entry of t.thread ?? []) {
    const lines = conversations.get(entry.sessionKey) ?? [];
    conversations.set(entry.sessionKey, lines);
    if (entry.kind === "message") {
      const who =
        entry.actor === undefined || entry.delegate !== undefined
          ? `${doneByText(entry)} via ${entry.channel}`
          : actorText(entry.actor);
      const text = entry.text.split("\n").join("\n      ");
      lines.push(
        `    ${entry.at} ${who}:\n      ${text}\n      (${deliveryState(t, entry)})\n`,
      );
    } else {
      const stage = entry.stage === undefined ? "" : ` ${entry.stage}`;
      const visit = entry.visit === undefined ? "" : `, visit ${entry.visit}`;
      lines.push(
        `    ${entry.at} turn ${entry.turn}${stage}${visit}, attempt ${entry.attempt}: ${entry.reply}\n`,
      );
    }
  }
  return [...conversations]
    .map(
      ([key, lines]) =>
        `  thread with ${key.replace(`${t.id}:`, "")}:\n${lines.join("")}`,
    )
    .join("");
}

/**
 * What the policy of each gate would have done, open gates and answered ones, with the facts and
 * the votes it rests on (docs/autonomy.md). Nothing for a task whose gates have no policy.
 */
function assessmentLines(gates: TaskDetail["gates"]): string {
  const each = gates.flatMap((gate) => {
    const a = gate.assessment;
    if (a === undefined) return [];
    const answer =
      gate.status === "open"
        ? "open"
        : `answered${gate.choice === undefined ? "" : ` ${gate.choice}`}`;
    return [
      `    gate ${gate.id} (${gate.gate}, ${answer}): ${assessmentText(a.result, a.decided)}\n`,
      ...a.facts.map(
        (f) =>
          `      ${f.name}: ${f.holds ? "holds" : "does not hold"} (${f.detail})\n`,
      ),
      ...a.votes.map((v) => `      ${voteText(v)}\n`),
    ];
  });
  return each.length === 0
    ? ""
    : `  autonomy policy (shadow: what it would have done, the gates open all the same):\n${each.join("")}`;
}

/** After the status of a completed task whose delivery had nothing to deliver: why there is no pull request. */
const unchangedText = (t: TaskDetail): string =>
  t.status === "completed" && t.nothingDelivered !== undefined
    ? `: ${nothingText(t.nothingDelivered)}`
    : "";

/** The task as `ofs show` prints it. */
function printTask(io: CliIO, record: Shown, asJson: boolean): number {
  const { decisionsText, ...task } = record;
  if (asJson) {
    json(io, task);
    return EXIT.ok;
  }
  const t = { ...task, decisionsText };
  io.stdout(`task ${t.id} in ${t.factory.name} (${t.factory.id})\n`);
  io.stdout(labelLines(t));
  io.stdout(createdByLine(t));
  io.stdout(triggerLine(t));
  io.stdout(`  request: ${t.request}\n`);
  io.stdout(criteriaLines(t));
  io.stdout(t.decisionsText);
  io.stdout(
    `  status: ${t.status}${t.failureReason ? ` (${t.failureReason})` : ""}${unchangedText(t)}\n`,
  );
  // A person finished this task's work by hand: the status is unchanged (335).
  if (t.resolved !== undefined) io.stdout(`  ${resolutionLine(t.resolved)}\n`);
  io.stdout(nearMatchLines(t));
  io.stdout(interventionLines(t));
  io.stdout(delegatedLines(t));
  if (t.waiting !== undefined) io.stdout(`  waiting: ${t.waiting}\n`);
  if (t.retryDueAt !== undefined)
    io.stdout(`  next run of its command stage: ${t.retryDueAt}\n`);
  // A failed cleanup is not silent: every `x-ofs.finally` step that did not succeed.
  for (const step of t.finallyProblems)
    io.stdout(
      `  finally ${step.name} (after ${step.end}): ${step.result}${step.reason === undefined ? "" : ` — ${step.reason}`}\n`,
    );
  io.stdout(
    `  position: ${t.position.scopes.join(" > ")}: ${t.position.phase}${t.position.stage ? ` ${t.position.stage}` : ""}\n`,
  );
  io.stdout(runToLines(t));
  io.stdout(`  factory digest: ${factoryLine(t)}\n`);
  io.stdout(`  factory read from: ${factorySourceText(t.factorySource)}\n`);
  io.stdout(effortLine(t));
  for (const hold of t.holds ?? []) io.stdout(`  held: ${hold.message}\n`);
  io.stdout(`  workspace: ${t.workspace}\n`);
  io.stdout(folders.scratchText(t.scratch));
  io.stdout(deliveryLine(t));
  if (t.repositories.length > 0)
    io.stdout(`  repositories:\n${formatRepositories(t.repositories, "    ")}`);
  io.stdout(costLine(t));
  io.stdout(agentTimeLine(t));
  io.stdout(reportedEffortLines(t));
  io.stdout(documentLines(t.documents));
  io.stdout(leftOutLines(t.documentsLeftOut));
  io.stdout(findingsText(t.findings));
  io.stdout(refusalsText(t.refusals));
  io.stdout(threadLines(t));
  for (const gate of t.openGates)
    io.stdout(formatGate(gate).replace(/^/gm, "  "));
  io.stdout(assessmentLines(t.gates));
  const stages = Object.entries(t.outputs);
  if (stages.length > 0) io.stdout("  outputs:\n");
  for (const [stage, o] of stages)
    io.stdout(
      `    ${stage} (visit ${o.visit}): ${JSON.stringify(o.outputs)}\n`,
    );
  return EXIT.ok;
}
