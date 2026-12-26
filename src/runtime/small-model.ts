/**
 * What the turns of the small model share, which writes the title of a task (`title.ts`), chooses
 * its branch (`branch-choice.ts`) and sorts complaints (`sort-complaints.ts`): one short turn
 * beside the tasks' work, in an empty folder.
 */
import { mkdirSync, rmSync } from "node:fs";
import { isUnattended } from "../exec/attended.js";
import {
  newEvent,
  type EventContext,
  type PayloadMap,
} from "../exec/events.js";
import { rootRunId } from "../exec/ids.js";
import { LimitedDriver } from "../exec/limited-driver.js";
import type { Parsed } from "../exec/protocol.js";
import type { NewTurn, Store } from "../exec/store.js";
import { reportedContext } from "../exec/turn-cost.js";
import { HarnessError } from "../harness/errors.js";
import { MemorySessionTable } from "../harness/session-table.js";
import type {
  AgentDriver,
  EffectiveWorker,
  TurnResult,
} from "../model/types.js";
import type { FactoryRuntime } from "./factory-runtime.js";
import type { Runtime } from "./runtime.js";
import { titleAgent, type TitleAgent } from "./title-model.js";

/** A turn takes seconds: one that takes longer than this is given up. */
const LIMITS = { stallMs: 60_000, maxMs: 60_000 };

/** An error that may be of the model asked for: the account does not have it, or the agent refused it. */
export const mayBeOfTheModel = (error: unknown): boolean =>
  error instanceof HarnessError &&
  (error.code === "config" || error.code === "protocol");

/** The workers whose agents may do work nobody attends: not every one (`attended.ts`). */
export function unattendedWorkers({
  effective,
  roles,
}: Pick<FactoryRuntime, "effective" | "roles">): Record<
  string,
  EffectiveWorker
> {
  const unattended = roles?.().unattended;
  if (unattended === undefined) return effective.workers;
  return Object.fromEntries(
    Object.entries(unattended.workers).filter(([, { harness }]) =>
      unattended.mayRun(harness.type),
    ),
  );
}

/** Runs `work` with a driver of its own in the empty folder `cwd`; both are gone when it ends. */
export async function inEmptyFolder(
  { store }: Pick<FactoryRuntime, "store">,
  createDriver: (sessions: MemorySessionTable) => AgentDriver,
  cwd: string,
  work: (driver: LimitedDriver) => Promise<void>,
): Promise<void> {
  // A process that died may have left it.
  rmSync(cwd, { recursive: true, force: true });
  mkdirSync(cwd, { recursive: true });
  // Its own driver: the sessions are of no use to a task, and the process ends with the work.
  const driver = new LimitedDriver(
    createDriver(new MemorySessionTable()),
    store,
  );
  try {
    await work(driver);
  } finally {
    await driver.close();
    // On Windows a folder stays in use for a moment after its process ended.
    rmSync(cwd, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
}

/** The agent and the models to ask for a task: of one nobody attends, not every worker's. */
export function smallAgent(
  runtime: Runtime,
  prepared: FactoryRuntime,
  taskId: string,
): TitleAgent | undefined {
  const { effective, store } = prepared;
  const workers = isUnattended(store, taskId)
    ? unattendedWorkers(prepared)
    : effective.workers;
  const factory = { foreman: effective.foreman, workers };
  return titleAgent(factory, runtime.config(), runtime.env);
}

/** What the turns for one task are asked with. */
export interface SmallWork {
  store: Store;
  taskId: string;
  agent: TitleAgent;
  driver: AgentDriver;
  cwd: string;
  signal: AbortSignal;
}

/** One turn: which model is asked what, in which conversation. */
export interface SmallTurn {
  kind: "title" | "branch";
  /** The system prompt. */
  system: string;
  attempt: number;
  model: string;
  sessionKey: string;
  prompt: string;
}

const workerOf = (
  { kind, system, model }: SmallTurn,
  adapter: string,
): EffectiveWorker => ({
  id: kind,
  local: false,
  role: kind,
  prompt: system,
  harness: { type: adapter, model },
  secrets: [],
  mcpServers: {},
  requiredRepos: [],
  hooks: [],
  ext: {},
});

/** The turn's transcript row and its `turn.completed`: what it cost counts in the task's cost. */
function recordTurn(
  { store, taskId }: SmallWork,
  turn: SmallTurn,
  result: TurnResult,
  context: EventContext,
  durationMs: number,
): void {
  const { kind, sessionKey, attempt, prompt } = turn;
  const { text, toolCalls, resumed, sessionId, usage, stopReason, limits } =
    result;
  const row: NewTurn = {
    taskId,
    sessionKey,
    kind,
    attempt,
    prompt,
    text,
    toolCalls,
    resumed,
  };
  if (sessionId !== undefined) row.sessionId = sessionId;
  if (usage !== undefined) row.usage = usage;
  if (stopReason !== undefined) row.stopReason = stopReason;
  store.transaction(() => {
    const completed: PayloadMap["turn.completed"] = {
      kind,
      sessionKey,
      attempt,
      prompt: store.putText(prompt),
      reply: store.putText(text),
      toolCalls: toolCalls.length,
      durationMs,
    };
    if (usage !== undefined) completed.usage = usage;
    if (limits !== undefined) completed.limits = limits;
    if (stopReason !== undefined) completed.stopReason = stopReason;
    store.insertTurn(row);
    store.append(taskId, [newEvent("turn.completed", completed)], context);
  });
}

/** Asks once and records the turn; the reply, or why it is none, and the model that ran. */
export async function smallTurn(
  work: SmallWork,
  turn: SmallTurn,
): Promise<{ reply: Parsed<string>; model: string }> {
  const { driver, taskId, agent, cwd, signal } = work;
  const worker = workerOf(turn, agent.adapter);
  const began = Date.now();
  const result = await driver.runTurn({
    taskId,
    kind: turn.kind,
    worker,
    sessionKey: turn.sessionKey,
    cwd,
    prompt: turn.prompt,
    meta: { attempt: turn.attempt },
    limits: LIMITS,
    signal,
  });
  const context = reportedContext(
    {
      runId: rootRunId(taskId),
      worker: worker.id,
      adapter: agent.adapter,
      model: turn.model,
    },
    result,
  );
  recordTurn(work, turn, result, context, Date.now() - began);
  const stopped = result.stopReason ?? "end_turn";
  const reply: Parsed<string> =
    stopped === "end_turn"
      ? { ok: true, value: result.text }
      : { ok: false, error: `the turn did not end by itself (${stopped})` };
  return { reply, model: context.model ?? turn.model };
}
