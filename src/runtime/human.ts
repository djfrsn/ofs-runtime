/**
 * Acts for the human: answer a gate, cancel a task, pause, stop or resume one, retry a failed or cancelled task, open an ended one again, write to a
 * worker of a running task (`ofs say`), say of a released version what is done and what is wrong (`ofs done`), accept a change of a factory's files for a task, start or dismiss a
 * factory proposal (`ofs improve`, which spends the allowance), dismiss a group of complaints, take
 * one out of it or start its fix (`ofs complaints`). Marking a failed task as finished
 * by hand (`ofs resolve`) acts for the human too and lives in `resolve.ts`, which uses the guards below. Only the CLI and the acting folder
 * of the control room's server (`src/app/server/act/`) import this module; the read/start API
 * (`api.ts`) does not, so an agent-facing interface built on that API cannot reach these
 * functions.
 *
 * Each function refuses to run inside an agent session: `OFS_AGENT_SESSION` is set in every
 * agent process the harness starts, and the coding agents a person uses themselves mark the
 * commands they run (`CODING_AGENT_MARKERS`). These guards stop a well-behaved agent and
 * accidents; they are not a security boundary against a process of the same OS user that lies
 * about its environment. None of the functions runs the task: continue it with `continueTask`
 * or a runner.
 */
import { noteActor } from "../exec/actor.js";
import { acceptFactory } from "../exec/factory-accept.js";
import { factoryState } from "../exec/factory-digest.js";
import {
  answerGate as writeAnswer,
  carryCriteria,
  type AnswerCriteria,
  type GateAnswerInput,
} from "../exec/gates.js";
import type { Who } from "../exec/interventions.js";
import type { Message } from "../exec/message-send.js";
import type { Reopening } from "../exec/reopen-plan.js";
import {
  TERMINAL_STATUSES,
  type GateRecord,
  type TaskRecord,
} from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { DelegableCommand } from "../registry/delegates.js";
import { AGENT_SESSION_MARKER } from "../harness/env.js";
import type { ProposalRecord } from "../improve/records.js";
import {
  acceptForTask,
  digestToAccept,
  type AcceptedChange,
} from "./accept-change.js";
import { personActor } from "./actor.js";
import { sessionMarker } from "./agent-marker.js";
import { chooseFactory } from "./choose-factory.js";
import {
  dismissGroup,
  startFix,
  takeOut,
  type DismissedGroup,
  type GroupFix,
  type TakenOut,
} from "./complaints.js";
import {
  dismissImprovement as writeDismiss,
  runImprove,
  waitingGate,
  type ImproveOptions,
  type ImproveOutcome,
} from "./improve.js";
import {
  gateSummary,
  locateGate,
  locateTask,
  storedLabels,
  taskSummary,
  type GateSummary,
  type TaskSummary,
} from "./records.js";
import { reopenLocated, type ReopenedTask } from "./reopen.js";
import type { Runtime } from "./runtime.js";
import {
  cancelLocated,
  pauseLocated,
  resumeLocated,
  retryLocated,
  sendLocated,
  type CancelOptions,
  type PausedTask,
  type PauseOptions,
  type SentMessage,
} from "./task-commands.js";
import {
  answerLocatedVersion,
  type AnsweredVersion,
  type VersionAnswer,
} from "./version-answer.js";

export { agentMarker, CODING_AGENT_MARKERS } from "./agent-marker.js";

/** How a delegate is given `command`, for the refusal of an agent that ran it without `--as`. */
const delegateHint = (command: DelegableCommand): string =>
  ` A delegate can be given this command: when \`delegates.<name>.commands\` in config.yaml names the task's factory and ${command} (docs/config.md), run ofs ${command} with --as <name>.`;

export class HumanOnlyError extends Error {
  /** `delegable`: the command, when the message is to say that a delegate can be given it. */
  constructor(action: string, why: string, delegable?: DelegableCommand) {
    super(
      `refusing to ${action}: ${why}. Without --as, only a person answers gates, cancels, pauses, stops, resumes, retries, reopens or resolves tasks, writes to a running task, gives a mark a factory keeps for a person, accepts a changed factory, changes where one is read from or unregisters one with tasks, starts or dismisses factory proposals, dismisses or regroups complaints or starts their fix, and installs, links, enables, disables or uninstalls plugins; run the command in your own terminal.${delegable === undefined ? "" : delegateHint(delegable)}`,
    );
  }
}

/**
 * Throws when the runtime's environment (for the CLI: the process environment) carries an agent
 * marker, or when this process runs inside an agent session the runtime started. `delegable` is the
 * command, when a delegate can be given it: a coding agent is then told so. A worker of a task is
 * nobody's delegate and is not.
 */
export function assertHuman(
  runtime: Pick<Runtime, "env">,
  action: string,
  delegable?: DelegableCommand,
): void {
  const marker = sessionMarker(runtime.env);
  if (marker === AGENT_SESSION_MARKER)
    throw new HumanOnlyError(
      action,
      `this command runs inside an agent session (${AGENT_SESSION_MARKER} is set)`,
    );
  if (marker !== undefined)
    throw new HumanOnlyError(
      action,
      `this command runs inside a coding agent (${marker} is set)`,
      delegable,
    );
}

export interface HumanActor {
  /** Who acts. Default `human`. */
  by?: string;
  /** Where from. Default `cli`. */
  channel?: string;
  /** The person's name, when the caller knows who sent the act (the control room's server). */
  name?: string;
  /** Whether the command ran in an interactive terminal; recorded in the event. */
  interactive?: boolean;
}

/** The person as their event records them: `by`, `channel` and the `actor` that agrees with both. */
export function whoOf(runtime: Runtime, actor: HumanActor): Who {
  const out: Who = { by: actor.by ?? "human", channel: actor.channel ?? "cli" };
  if (actor.interactive !== undefined) out.interactive = actor.interactive;
  noteActor(out, personActor(runtime, actor));
  return out;
}

/** An answer as a person gives it. */
export type HumanAnswer = Pick<GateAnswerInput, "choice" | "text" | "to"> &
  AnswerCriteria & {
    /** The request of the task an approved proposal starts, in place of the proposed one. */
    request?: string;
  };

/** The answer as it is written, with who gives it. */
function inputOf(
  runtime: Runtime,
  answer: HumanAnswer,
  who: HumanActor,
): GateAnswerInput {
  const input: GateAnswerInput = {
    channel: who.channel ?? "cli",
    actor: personActor(runtime, who),
  };
  if (who.interactive !== undefined) input.interactive = who.interactive;
  if (answer.choice !== undefined) input.choice = answer.choice;
  if (answer.text !== undefined) input.text = answer.text;
  if (answer.to !== undefined) input.to = answer.to;
  carryCriteria(input, answer);
  return input;
}

/** The gate with its answer, once it was written. */
function answeredGate(
  { entry, store }: Pick<ReturnType<typeof locateGate>, "entry" | "store">,
  gate: GateRecord,
): GateSummary {
  // The answer names the task's ticket key beside its id, as every other reader does (403).
  return gateSummary(
    entry,
    gate,
    store.now(),
    storedLabels(store, gate.taskId),
  );
}

/** Records the human's answer to an open gate. The task continues on its next run. */
export function answerGate(
  runtime: Runtime,
  gateId: string,
  answer: Omit<HumanAnswer, "request">,
  who: HumanActor = {},
): GateSummary {
  assertHuman(runtime, "answer a gate");
  const located = locateGate(runtime, gateId);
  const input = inputOf(runtime, answer, who);
  const by = who.by ?? "human";
  return answeredGate(located, writeAnswer(located.store, gateId, input, by));
}

/**
 * The same, for every gate: approving a proposed improvement also starts the task that makes the
 * change, queued as `ofs run --detach` queues one, whose id is `started` (docs/improve.md).
 */
export async function giveAnswer(
  runtime: Runtime,
  gateId: string,
  answer: HumanAnswer,
  who: HumanActor = {},
): Promise<{ gate: GateSummary; started?: string }> {
  assertHuman(runtime, "answer a gate");
  const located = locateGate(runtime, gateId);
  const { store } = located;
  const input = inputOf(runtime, answer, who);
  const by = who.by ?? "human";
  const { approveProposal } = await import("./approve-proposal.js");
  const how = { by, edited: answer.request };
  const started = await approveProposal(runtime, located, input, how);
  if (started === undefined)
    return {
      gate: answeredGate(located, writeAnswer(store, gateId, input, by)),
    };
  const gate = answeredGate(located, store.getGate(gateId) ?? located.gate);
  return { gate, started };
}

/** Cancels a task that has not finished, and runs its closing steps as `cancelLocated` says. */
export async function cancelTask(
  runtime: Runtime,
  named: string,
  options: HumanActor & CancelOptions = {},
): Promise<TaskSummary> {
  assertHuman(runtime, "cancel a task");
  // The task is named by its id or by a ticket key only one task carries (decision 403);
  // everything after this point uses the task's own id.
  const found = locateTask(runtime, named);
  return cancelLocated(runtime, found, options, whoOf(runtime, options));
}

/** Pauses a task (`ofs pause`) or stops it (`ofs stop <task>`), as `pauseLocated` says. */
export function pauseTask(
  runtime: Runtime,
  named: string,
  options: HumanActor & PauseOptions,
): PausedTask {
  assertHuman(runtime, `${options.how} a task`, options.how);
  const found = locateTask(runtime, named);
  return pauseLocated(found, options, whoOf(runtime, options));
}

/** Lets a paused or stopped task go on; refuses one that is not paused. */
export function resumeTask(
  runtime: Runtime,
  named: string,
  options: HumanActor & { note?: string } = {},
): TaskSummary {
  assertHuman(runtime, "resume a task", "resume");
  const found = locateTask(runtime, named);
  return resumeLocated(found, options, whoOf(runtime, options));
}

/** Makes a failed or cancelled task runnable again from the step it ended at. */
export function retryTask(
  runtime: Runtime,
  named: string,
  options: HumanActor & { note?: string } = {},
): TaskSummary {
  assertHuman(runtime, "retry a task");
  const found = locateTask(runtime, named);
  return retryLocated(found, options, whoOf(runtime, options));
}

/** Opens a completed or failed task again: everything from a stage on runs again (`ofs reopen`). */
export async function reopenTask(
  runtime: Runtime,
  named: string,
  reopening: Reopening,
  who: HumanActor = {},
): Promise<ReopenedTask> {
  assertHuman(runtime, "reopen a task", "reopen");
  const found = locateTask(runtime, named);
  return reopenLocated(runtime, found, reopening, whoOf(runtime, who));
}

/** Says of a released version what is done and what is wrong (`ofs done`), as `answerLocatedVersion` says. */
export async function answerVersion(
  runtime: Runtime,
  answer: VersionAnswer,
  who: HumanActor & { factory?: string } = {},
): Promise<AnsweredVersion> {
  assertHuman(runtime, "mark a version done", "mark");
  const entry = await chooseFactory(runtime, who.factory);
  const by = whoOf(runtime, who);
  return answerLocatedVersion(runtime, entry, answer, { mark: by, reopen: by });
}

/** Sends a person's words to a worker of a running task (`ofs say`), as `sendLocated` says. */
export async function sendMessage(
  runtime: Runtime,
  named: string,
  message: Message,
  who: HumanActor = {},
): Promise<SentMessage> {
  assertHuman(runtime, "write to a task");
  const found = locateTask(runtime, named);
  return sendLocated(found, message, whoOf(runtime, who));
}

/**
 * Starts the task that proposes an improvement for a candidate pattern of the factory's log
 * (`ofs improve`). It spends the allowance, so only a person starts it.
 */
export function improveFactory(
  runtime: Runtime,
  options: Omit<ImproveOptions, "who">,
  who: HumanActor = {},
): Promise<ImproveOutcome> {
  assertHuman(runtime, "propose a factory change");
  return runImprove(runtime, { ...options, who: whoOf(runtime, who) });
}

/** Rejects a proposal that is a task at its gate, which needs a reason (`ofs improve dismiss`). */
export function rejectProposal(
  runtime: Runtime,
  id: string,
  reason: string | undefined,
  who: HumanActor = {},
): GateSummary {
  assertHuman(runtime, "dismiss a factory proposal");
  const answer: Omit<HumanAnswer, "request"> = { choice: "reject" };
  if (reason !== undefined) answer.text = reason;
  const { store, task } = locateTask(runtime, id);
  return answerGate(runtime, waitingGate(store, task.id), answer, who);
}

/** Dismisses an open proposal of the older kind (`ofs improve dismiss`): its signals are not counted again. */
export function dismissImprovement(
  runtime: Runtime,
  id: string,
  options: { factory?: string; reason?: string } = {},
  who: HumanActor = {},
): Promise<ProposalRecord> {
  assertHuman(runtime, "dismiss a factory proposal");
  return writeDismiss(runtime, id, { ...options, by: who.by ?? "human" });
}

/** Puts a group of complaints away until a new one of it comes in (`ofs complaints dismiss`). */
export async function dismissComplaints(
  runtime: Runtime,
  group: string,
  options: { factory?: string; reason?: string } = {},
  who: HumanActor = {},
): Promise<DismissedGroup> {
  assertHuman(runtime, "dismiss complaints");
  return dismissGroup(runtime, group, { ...options, who: whoOf(runtime, who) });
}

/** Takes one complaint out of its group (`ofs complaints take-out`). */
export async function takeComplaintOut(
  runtime: Runtime,
  complaint: string,
  options: { factory?: string } = {},
  who: HumanActor = {},
): Promise<TakenOut> {
  assertHuman(runtime, "take a complaint out of its group");
  return takeOut(runtime, complaint, { ...options, who: whoOf(runtime, who) });
}

/** Starts the one task that fixes a group of complaints (`ofs complaints fix`). */
export async function fixComplaints(
  runtime: Runtime,
  group: string,
  options: { factory?: string } = {},
  who: HumanActor = {},
): Promise<GroupFix> {
  assertHuman(runtime, "start a fix of complaints");
  return startFix(runtime, group, { ...options, who: whoOf(runtime, who) });
}

/**
 * Accepts the factory as its files are now for one task (`ofs accept <task>`,
 * D-own-files-1): the files are read and validated, and their digest is logged as the one the task
 * runs under from its next run. Refuses a finished task and one that already runs under it.
 */
export async function acceptFactoryChange(
  runtime: Runtime,
  named: string,
  actor: HumanActor = {},
): Promise<AcceptedChange> {
  assertHuman(runtime, "accept a factory change");
  return acceptForTask(
    runtime,
    locateTask(runtime, named),
    whoOf(runtime, actor),
  );
}

/**
 * Accepts the factory as its files are now for every unfinished task of `entry` that runs under
 * another digest (`ofs accept --all`). A task created before digests, with none recorded, is left
 * alone.
 */
export async function acceptFactoryChanges(
  runtime: Runtime,
  entry: RegisteredFactory,
  actor: HumanActor = {},
): Promise<AcceptedChange[]> {
  assertHuman(runtime, "accept a factory change");
  const store = runtime.store(entry);
  const who = whoOf(runtime, actor);
  // Each task from its own source (415), one read per source, and every source read and
  // validated before the first acceptance is written: a source that fails accepts nothing.
  const digests = new Map<string, Promise<string>>();
  const changed: { task: TaskRecord; current: string; digest: string }[] = [];
  for (const task of store.listTasks()) {
    if (TERMINAL_STATUSES.includes(task.status)) continue;
    const current = factoryState(store, task.id).digest;
    if (current === undefined) continue;
    const read = await runtime.source(entry, task.id, { withState: false });
    const reading =
      digests.get(read.key) ?? digestToAccept(runtime, entry, task.id);
    digests.set(read.key, reading);
    const digest = await reading;
    if (current !== digest) changed.push({ task, current, digest });
  }
  // One transaction for the batch, each task checked again inside it: one that ended, or whose
  // digest another process accepted meanwhile, is left as it now is, not refused half-way.
  return store.transaction(() => {
    const out: AcceptedChange[] = [];
    for (const { task, current, digest } of changed) {
      const now = store.getTask(task.id);
      if (!now || TERMINAL_STATUSES.includes(now.status)) continue;
      if (factoryState(store, task.id).digest !== current) continue;
      acceptFactory(store, task.id, digest, who);
      out.push({
        task: taskSummary(entry, store.getTask(task.id) ?? task, store),
        from: current,
        digest,
      });
    }
    return out;
  });
}
