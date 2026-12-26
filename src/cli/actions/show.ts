/** The work of `ofs show`; `src/cli/commands/show.ts` declares the command. */
import { assessmentText, voteText } from "../../autonomy/text.js";
import { nothingText } from "../../deliver/state.js";
import { actorText } from "../../exec/actor.js";
import { approvalText, doneByText } from "../../exec/answerer.js";
import { branchChoiceText } from "../../exec/branch-log.js";
import { effortText } from "../../exec/effort.js";
import { shortDigest } from "../../exec/factory-digest.js";
import { factorySourceText } from "../../exec/factory-source-types.js";
import { findingsText } from "../../exec/findings.js";
import type { ThreadEntry } from "../../exec/message-log.js";
import { interventionBy, interventionText } from "../../exec/intervened.js";
import { qaLine } from "../../exec/qa.js";
import { refusalsText } from "../../exec/refusals.js";
import { targetText } from "../../exec/run-to.js";
import { statesText } from "../../exec/states-text.js";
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
import { standsStill } from "../../runtime/runner-holds.js";
import type { Runtime } from "../../runtime/runtime.js";
import * as folders from "../../runtime/scratch.js";
import { agentTimeText } from "../../model/agent-time.js";
import type { TaskTimes } from "../../exec/times.js";
import { withPresentFactory } from "../../runtime/present-factory.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { endedText, noTurnText } from "../message-text.js";
import { nearMatchLines, resolutionLine } from "../resolution-line.js";
import {
  formatGate,
  formatRepositories,
  json,
  withRuntime,
} from "../shared.js";
import { taskIdOf } from "../task-ref.js";
import { criteriaLines, reviewerLine, reviewLines } from "./show-criteria.js";
import { originLines } from "./show-origin.js";
import { roundsLines } from "./show-rounds.js";
import { noteWorkers, workerLines, type WithWorkers } from "./show-workers.js";
import { renderTaskTimes, type TimesTextOptions } from "./show-times.js";

export interface ShowFlags {
  json?: boolean;
  /** Print where the task's time went instead of the task (`show-times.ts`). */
  times?: boolean;
  /** With `--times`: print every command whole instead of cut to one line that fits. */
  wide?: boolean;
}

/** The short digest of the factory the task runs under, and whether its files are others now. */
function factoryLine(t: TaskDetail): string {
  const digest =
    t.factoryDigest === undefined
      ? "none recorded"
      : shortDigest(t.factoryDigest);
  if (t.factoryProblem !== undefined) return `${digest}; ${t.factoryProblem}`;
  if (t.factoryNow === undefined) return digest;
  return `${digest}; older than the factory's present files (${shortDigest(t.factoryNow)}): the task goes on with the files it started with, or move it to the present ones with: ofs accept ${t.id}`;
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

/** The branch the task's log names, and what it is to the task; nothing on the default branch. */
const targetLine = (
  { targetBranch, startBranch }: TaskDetail,
  what: string,
): string =>
  targetBranch === undefined
    ? ""
    : `  target branch: ${targetBranch} (${startBranch === undefined ? what : `lands on it; starts from ${startBranch}`})\n`;

/** What a model chose for the task's branch, and why; nothing when none was asked. */
const choiceLine = ({ branchChoice, status }: TaskDetail): string =>
  branchChoice === undefined
    ? ""
    : `  branch chosen: ${branchChoiceText(branchChoice, status === "cancelled")}\n`;

/**
 * The pull request the runtime delivered and the stack it is in, or nothing when it delivered
 * none. The task a task is on top of is its own line, whether it has delivered yet or not
 * (docs/delivery.md).
 */
function deliveryLine(t: TaskDetail): string {
  const onto =
    t.onto === undefined
      ? `${targetLine(t, "starts from it and lands on it")}${choiceLine(t)}`
      : `  on top of: task ${t.onto.task} (branch ${t.onto.branch})\n${targetLine(t, "lands on it after that task")}`;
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
type Shown = TaskDetail &
  folders.WithScratch &
  WithWorkers & {
    decisionsText: string;
    /** What the last review said of each criterion, by its id (`show-criteria.ts`). */
    reviewed: Map<string, string>;
    /** The line of the task's reviewer (`show-criteria.ts`). */
    reviewer: string;
  };

async function shown(
  runtime: Runtime,
  named: string,
  home: string,
): Promise<Shown> {
  const task = await withPresentFactory(
    runtime,
    await withTaskDecisions(runtime, getTask(runtime, named)),
  );
  const located = locateTask(runtime, task.id);
  const { store } = located;
  folders.noteScratch(task, store);
  await noteWorkers(task, store);
  // A running task may wait for the machine's work pool; read only for one that runs.
  if (task.status === "running" && task.waiting === undefined) {
    const { poolWaits } = await import("../../runtime/work-status.js");
    const waiting = poolWaits(home).get(task.id);
    if (waiting !== undefined) task.waiting = waiting;
  }
  // A task whose own wait is over keeps its words, and says beside them why it still stands.
  const still = standsStill(runtime.machine, located);
  if (still !== undefined)
    task.waiting =
      task.waiting === undefined ? still : `${task.waiting}; ${still}`;
  const reviewed =
    task.criteria === undefined
      ? new Map<string, string>()
      : await reviewLines(store, task.id);
  const reviewer = reviewerLine(store, task.id);
  if (task.decisions === undefined)
    return { ...task, reviewed, reviewer, decisionsText: "" };
  const { shownDecisions } = await import("../../exec/decisions.js");
  return {
    ...task,
    reviewed,
    reviewer,
    decisionsText: shownDecisions(task.decisions),
  };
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

const DELEGATED_WORDS = {
  retry: "retried",
  reopen: "reopened",
  cancel: "cancelled",
  pause: "paused",
  stop: "stopped",
  resume: "resumed",
} as const;

/** The commands a delegate gave for the task, oldest first: when, by whom, for whom and why. */
function delegatedLines(t: TaskDetail): string {
  const lines = (t.delegated ?? []).map((act) => {
    const what = DELEGATED_WORDS[act.command];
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
  message: Pick<
    Extract<ThreadEntry, { kind: "message" }>,
    "deliveredAt" | "duringTurn" | "way" | "noTurnAhead" | "to"
  >,
): string {
  if (message.duringTurn === true)
    return `delivered during the turn, at ${message.deliveredAt}`;
  const held = message.way === "after-turn";
  // How it was sent is said of one that is over too: it explains why a turn did not get it.
  const sent = held
    ? "; sent to be held until this worker's turn had ended"
    : "";
  if (message.deliveredAt !== undefined)
    return `delivered with the turn that ended at ${message.deliveredAt}${sent}`;
  if (TERMINAL_STATUSES.includes(t.status))
    return `not delivered${sent}: ${endedText(t.status, message.to, t.id)}`;
  if (message.noTurnAhead === true)
    return `not delivered${sent}: ${noTurnText(message.to, t.id)}`;
  return held
    ? "not delivered yet: it is held until this worker's turn has ended, goes with its next prompt, and counts as delivered when the turn of that prompt ends"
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
  const { decisionsText, reviewed, reviewer, ...task } = record;
  if (asJson) {
    json(io, task);
    return EXIT.ok;
  }
  const t = { ...task, decisionsText };
  io.stdout(`task ${t.id} in ${t.factory.name} (${t.factory.id})\n`);
  io.stdout(labelLines(t));
  io.stdout(originLines(t));
  io.stdout(`  request: ${t.request}\n`);
  io.stdout(criteriaLines(t, reviewed));
  io.stdout(t.decisionsText);
  io.stdout(
    `  status: ${t.status}${t.failureReason ? ` (${t.failureReason})` : ""}${unchangedText(t)}\n`,
  );
  io.stdout(roundsLines(t));
  // A person finished this task's work by hand: the status is unchanged (335).
  if (t.resolved !== undefined) io.stdout(`  ${resolutionLine(t.resolved)}\n`);
  io.stdout(statesText(t.states));
  io.stdout(nearMatchLines(t));
  io.stdout(interventionLines(t));
  io.stdout(delegatedLines(t));
  io.stdout(qaLine(t.id, t.qa));
  if (t.waiting !== undefined) io.stdout(`  waiting: ${t.waiting}\n`);
  if (t.retryDueAt !== undefined) io.stdout(`  goes on at: ${t.retryDueAt}\n`);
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
  io.stdout(reviewer);
  for (const hold of t.holds ?? []) io.stdout(`  held: ${hold.message}\n`);
  io.stdout(`  workspace: ${t.workspace}\n`);
  io.stdout(folders.scratchText(t.scratch));
  io.stdout(deliveryLine(t));
  if (t.repositories.length > 0)
    io.stdout(`  repositories:\n${formatRepositories(t.repositories, "    ")}`);
  io.stdout(costLine(t));
  io.stdout(agentTimeLine(t));
  io.stdout(workerLines(t));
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
