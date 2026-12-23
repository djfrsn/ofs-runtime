/**
 * Acts for the human: answer a gate, cancel a task, retry a failed task, write to a worker of a
 * running task (`ofs say`), accept a change of a factory's files for a task, start or dismiss a
 * factory proposal (`ofs improve`, which spends the allowance). Marking a failed task as finished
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
 * or a runtime process.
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
import {
  cancelTask as writeCancel,
  retryTask as writeRetry,
  type Who,
} from "../exec/interventions.js";
import {
  lastConversation,
  writeMessage,
  type WrittenMessage,
} from "../exec/message-send.js";
import { TERMINAL_STATUSES, type TaskRecord } from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { FinallyStep } from "../exec/finally-steps.js";
import { AGENT_SESSION_MARKER } from "../harness/env.js";
import type { ProposalRecord } from "../improve/records.js";
import {
  acceptForTask,
  digestToAccept,
  type AcceptedChange,
} from "./accept-change.js";
import { personActor } from "./actor.js";
import { sessionMarker } from "./agent-marker.js";
import { runFinallyForTask, underOwnFactory } from "./finally.js";
import {
  dismissImprovement as writeDismiss,
  runImprove,
  type ImproveOptions,
  type ImproveOutcome,
} from "./improve.js";
import {
  gateSummary,
  locateGate,
  locateTask,
  LookupError,
  storedLabels,
  taskSummary,
  type GateSummary,
  type TaskSummary,
} from "./records.js";
import type { Runtime } from "./runtime.js";

export { agentMarker, CODING_AGENT_MARKERS } from "./agent-marker.js";

export class HumanOnlyError extends Error {
  constructor(action: string, why: string) {
    super(
      `refusing to ${action}: ${why}. Only a person answers gates, cancels, retries or resolves tasks, writes to a running task, accepts a changed factory, changes where one is read from or unregisters one with tasks, starts or dismisses factory proposals, and installs, links, enables, disables or uninstalls plugins; run the command in your own terminal.`,
    );
  }
}

/**
 * Throws when the runtime's environment (for the CLI: the process environment) carries an agent
 * marker, or when this process runs inside an agent session the runtime started.
 */
export function assertHuman(
  runtime: Pick<Runtime, "env">,
  action: string,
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

/** Records the human's answer to an open gate. The task continues on its next run. */
export function answerGate(
  runtime: Runtime,
  gateId: string,
  answer: Pick<GateAnswerInput, "choice" | "text" | "to"> & AnswerCriteria,
  who: HumanActor = {},
): GateSummary {
  assertHuman(runtime, "answer a gate");
  const { entry, store } = locateGate(runtime, gateId);
  const input: Parameters<typeof writeAnswer>[2] = {
    channel: who.channel ?? "cli",
    actor: personActor(runtime, who),
  };
  if (who.interactive !== undefined) input.interactive = who.interactive;
  if (answer.choice !== undefined) input.choice = answer.choice;
  if (answer.text !== undefined) input.text = answer.text;
  if (answer.to !== undefined) input.to = answer.to;
  carryCriteria(input, answer);
  const gate = writeAnswer(store, gateId, input, who.by ?? "human");
  // The answer names the task's ticket key beside its id, as every other reader does (403).
  return gateSummary(
    entry,
    gate,
    store.now(),
    storedLabels(store, gate.taskId),
  );
}

/**
 * Cancels a task that has not finished, then runs the factory's `x-ofs.finally` steps unless a
 * live runner holds the task, in which case that runner runs them when it stops. The command
 * therefore takes as long as the steps do (docs/cli.md); `onFinallyStep` is called before each.
 */
export async function cancelTask(
  runtime: Runtime,
  named: string,
  options: HumanActor & {
    reason?: string;
    onFinallyStep?: (step: FinallyStep) => void;
  } = {},
): Promise<TaskSummary> {
  assertHuman(runtime, "cancel a task");
  // The task is named by its id or by a ticket key only one task carries (decision 403);
  // everything after this point uses the task's own id.
  const { entry, store, task } = locateTask(runtime, named);
  const taskId = task.id;
  const who: Parameters<typeof writeCancel>[2] = whoOf(runtime, options);
  if (options.reason !== undefined) who.reason = options.reason;
  writeCancel(store, taskId, who);
  const lease = store.leaseOwner(taskId);
  if (
    (lease === undefined || lease.expiresAt <= store.now()) &&
    (await underOwnFactory(runtime, entry, store, taskId))
  ) {
    const config = runtime.config();
    const run: Parameters<typeof runFinallyForTask>[3] = {
      commands: { parent: runtime.env, pass: config.commands.env.pass },
      // The steps of the task's own source: a branch task's commit (415).
      root: (await runtime.source(entry, taskId, { withState: false })).root,
    };
    if (options.onFinallyStep !== undefined) run.onStep = options.onFinallyStep;
    await runFinallyForTask(entry, store, taskId, run);
  }
  return taskSummary(entry, store.getTask(taskId) ?? task, store);
}

/** Makes a failed task runnable again from the step that failed. */
export function retryTask(
  runtime: Runtime,
  named: string,
  options: HumanActor & { note?: string } = {},
): TaskSummary {
  assertHuman(runtime, "retry a task");
  const { entry, store, task } = locateTask(runtime, named);
  const taskId = task.id;
  const who: Parameters<typeof writeRetry>[2] = whoOf(runtime, options);
  if (options.note !== undefined) who.note = options.note;
  writeRetry(store, taskId, who);
  return taskSummary(entry, store.getTask(taskId) ?? task, store);
}

/** A message sent to a task's worker, and the task. */
export interface SentMessage extends WrittenMessage {
  task: TaskSummary;
}

/**
 * Sends a person's words to a worker of a running task (`ofs say`): `to`, or else the worker of
 * the agent stage the task entered last. They go out with that worker's next prompt.
 */
export async function sendMessage(
  runtime: Runtime,
  named: string,
  message: { to?: string; text: string },
  who: HumanActor = {},
): Promise<SentMessage> {
  assertHuman(runtime, "write to a task");
  const { entry, store, task } = locateTask(runtime, named);
  const { to } = message;
  // A worker that has not worked on the task yet is looked up in the factory's files, so that a
  // misspelled name is refused instead of logged as a message nobody will ever get.
  if (to !== undefined && lastConversation(store, task.id, to) === undefined) {
    const source = await runtime.source(entry, task.id);
    const { effective } = await runtime.prepare(entry, source);
    const workers = Object.keys(effective.workers);
    if (!workers.includes(to))
      throw new LookupError(
        `factory ${entry.name} has no worker ${JSON.stringify(to)}; its workers: ${workers.join(", ")}`,
      );
  }
  const written = writeMessage(store, task.id, message, whoOf(runtime, who));
  return {
    ...written,
    task: taskSummary(entry, store.getTask(task.id) ?? task, store),
  };
}

/**
 * Runs one proposal session for a candidate pattern of the factory's log (`ofs improve`). It
 * spends the allowance, so only a person starts it. Merges nothing.
 */
export function improveFactory(
  runtime: Runtime,
  options: Omit<ImproveOptions, "who">,
  who: HumanActor = {},
): Promise<ImproveOutcome> {
  assertHuman(runtime, "propose a factory change");
  return runImprove(runtime, {
    ...options,
    who: {
      by: who.by ?? "human",
      channel: who.channel ?? "cli",
      interactive: who.interactive ?? false,
    },
  });
}

/** Dismisses an open proposal (`ofs improve dismiss`): its signals are not counted again. */
export function dismissImprovement(
  runtime: Runtime,
  id: string,
  options: { factory?: string; reason?: string } = {},
  who: HumanActor = {},
): Promise<ProposalRecord> {
  assertHuman(runtime, "dismiss a factory proposal");
  return writeDismiss(runtime, id, { ...options, by: who.by ?? "human" });
}

/**
 * Accepts the factory as its files are now for one task (`ofs accept <task>`, decision
 * 257): the files are read and validated, and their digest is logged as the one the task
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
 * another digest (`ofs accept --all`), whether or not a run has found the change yet. A task
 * created before digests, with none recorded, is left alone: its next run records one.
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
