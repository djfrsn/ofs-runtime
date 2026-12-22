/**
 * Acts for the human: answer a gate, cancel a task, retry a failed task, accept a change of a
 * factory's files for a task, start or dismiss a factory proposal (`ofs improve`, which spends
 * the allowance). Marking a failed task as finished by hand (`ofs resolve`) acts for the human
 * too and lives in `resolve.ts`, which uses the guards below. Only the CLI imports
 * this module; the read/start API (`api.ts`) does not, so an agent-facing interface built on
 * that API cannot reach these functions.
 *
 * Each function refuses to run inside an agent session: `OFS_AGENT_SESSION` is set in every
 * agent process the harness starts, and the coding agents a person uses themselves mark the
 * commands they run (`CODING_AGENT_MARKERS`). These guards stop a well-behaved agent and
 * accidents; they are not a security boundary against a process of the same OS user that lies
 * about its environment. None of the functions runs the task: continue it with `continueTask`
 * or a runtime process.
 */
import { acceptFactory } from "../exec/factory-accept.js";
import { factoryState, shortDigest } from "../exec/factory-digest.js";
import { answerGate as writeAnswer } from "../exec/gates.js";
import {
  cancelTask as writeCancel,
  retryTask as writeRetry,
  type Who,
} from "../exec/interventions.js";
import { TERMINAL_STATUSES, type TaskRecord } from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { FinallyStep } from "../exec/finally-steps.js";
import { AGENT_SESSION_MARKER } from "../harness/env.js";
import type { ProposalRecord } from "../improve/records.js";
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
  storedTicket,
  taskSummary,
  type GateSummary,
  type TaskSummary,
} from "./records.js";
import type { Runtime } from "./runtime.js";

/**
 * Environment variables that mark a command as run by a coding agent. A name ending in `*`
 * matches every variable with that prefix.
 *
 * Seen in a Claude Code shell: `CLAUDECODE`, `CLAUDE_CODE_ENTRYPOINT`, `AI_AGENT`. Found in the
 * Codex binary as variables it sets for the commands it runs: `CODEX_THREAD_ID`, and
 * `CODEX_SANDBOX` inside its sandbox. Not verified: `OPENCODE`, `CURSOR_AGENT`, `GEMINI_CLI`.
 * `AIDER_*` are aider's configuration variables: a person who exports one in their own shell
 * profile is refused too, and the message names the variable to unset.
 */
export const CODING_AGENT_MARKERS: readonly string[] = [
  "CLAUDECODE",
  "CLAUDE_CODE_ENTRYPOINT",
  "AI_AGENT",
  "CODEX_SANDBOX",
  "CODEX_THREAD_ID",
  "OPENCODE",
  "CURSOR_AGENT",
  "GEMINI_CLI",
  "AIDER_*",
];

/** The first agent marker set (non-empty) in `env`: `OFS_AGENT_SESSION`, then the coding agents' markers. */
export function agentMarker(env: NodeJS.ProcessEnv): string | undefined {
  const isSet = (name: string) => {
    const value = env[name];
    return value !== undefined && value !== "";
  };
  if (isSet(AGENT_SESSION_MARKER)) return AGENT_SESSION_MARKER;
  for (const marker of CODING_AGENT_MARKERS) {
    if (marker.endsWith("*")) {
      const prefix = marker.slice(0, -1);
      const found = Object.keys(env).find(
        (name) => name.startsWith(prefix) && isSet(name),
      );
      if (found !== undefined) return found;
    } else if (isSet(marker)) {
      return marker;
    }
  }
  return undefined;
}

export class HumanOnlyError extends Error {
  constructor(action: string, why: string) {
    super(
      `refusing to ${action}: ${why}. Only a person answers gates, cancels, retries or resolves tasks, accepts a changed factory, changes where one is read from or unregisters one with tasks, and starts or dismisses factory proposals; run the command in your own terminal.`,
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
  const own = process.env[AGENT_SESSION_MARKER];
  const marker =
    own !== undefined && own !== ""
      ? AGENT_SESSION_MARKER
      : agentMarker(runtime.env);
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
  /** Whether the command ran in an interactive terminal; recorded in the event. */
  interactive?: boolean;
}

/** Records the human's answer to an open gate. The task continues on its next run. */
export function answerGate(
  runtime: Runtime,
  gateId: string,
  answer: { choice?: string; text?: string },
  who: HumanActor = {},
): GateSummary {
  assertHuman(runtime, "answer a gate");
  const { entry, store } = locateGate(runtime, gateId);
  const input: {
    choice?: string;
    text?: string;
    channel: string;
    interactive?: boolean;
  } = { channel: who.channel ?? "cli" };
  if (who.interactive !== undefined) input.interactive = who.interactive;
  if (answer.choice !== undefined) input.choice = answer.choice;
  if (answer.text !== undefined) input.text = answer.text;
  const gate = writeAnswer(store, gateId, input, who.by ?? "human");
  // The answer names the task's ticket key beside its id, as every other reader does (403).
  return gateSummary(
    entry,
    gate,
    store.now(),
    storedTicket(store, gate.taskId),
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
  writeCancel(store, taskId, {
    by: options.by ?? "human",
    channel: options.channel ?? "cli",
    ...(options.interactive !== undefined
      ? { interactive: options.interactive }
      : {}),
    ...(options.reason !== undefined ? { reason: options.reason } : {}),
  });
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
  writeRetry(store, taskId, {
    by: options.by ?? "human",
    channel: options.channel ?? "cli",
    ...(options.interactive !== undefined
      ? { interactive: options.interactive }
      : {}),
    ...(options.note !== undefined ? { note: options.note } : {}),
  });
  return taskSummary(entry, store.getTask(taskId) ?? task, store);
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

/** A factory change a person accepted for one task. */
export interface AcceptedChange {
  task: TaskSummary;
  /** The digest the task ran under; absent for a task that had none recorded. */
  from?: string;
  /** The digest it runs under from now on: the factory as its files are now. */
  digest: string;
}

function actorOf(actor: HumanActor): Who {
  const out: Who = { by: actor.by ?? "human", channel: actor.channel ?? "cli" };
  if (actor.interactive !== undefined) out.interactive = actor.interactive;
  return out;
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
  const { entry, store, task } = locateTask(runtime, named);
  // From the task's own source: the working tree as it is now, or the task's commit (415).
  const digest = await runtime.freshDigest(entry, task.id);
  const accepted = acceptFactory(store, task.id, digest, actorOf(actor));
  const out: AcceptedChange = {
    task: taskSummary(entry, store.getTask(task.id) ?? task, store),
    digest: accepted.digest,
  };
  if (accepted.from !== undefined) out.from = accepted.from;
  return out;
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
      digests.get(read.key) ?? runtime.freshDigest(entry, task.id);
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
      acceptFactory(store, task.id, digest, actorOf(actor));
      out.push({
        task: taskSummary(entry, store.getTask(task.id) ?? task, store),
        from: current,
        digest,
      });
    }
    return out;
  });
}

/** The change in words: `abc123def456 -> 0f1e2d3c4b5a`. */
export function changeText(change: AcceptedChange): string {
  return `${change.from === undefined ? "none" : shortDigest(change.from)} -> ${shortDigest(change.digest)}`;
}
