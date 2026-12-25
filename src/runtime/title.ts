/**
 * The title of a task nobody named, written by a small model beside the task's work: one short
 * turn as a judge's is, outside the executor, in an empty folder, with no tools and nothing of
 * the repository. No run waits for it, it holds no slot, and whatever goes wrong with it is an
 * event at most: the task keeps the name derived from its request (docs/cli.md).
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RUNTIME_ACTOR } from "../exec/actor.js";
import { isUnattended } from "../exec/attended.js";
import {
  newEvent,
  type EventContext,
  type NewEvent,
  type PayloadMap,
} from "../exec/events.js";
import { rootRunId, shortId } from "../exec/ids.js";
import { AgentLimitError, LimitedDriver } from "../exec/limited-driver.js";
import { TERMINAL_STATUSES, type NewTurn, type Store } from "../exec/store.js";
import { wantsTitle } from "../exec/title-log.js";
import { reportedContext } from "../exec/turn-cost.js";
import { describeError, HarnessError } from "../harness/errors.js";
import { MemorySessionTable } from "../harness/session-table.js";
import type {
  AgentDriver,
  EffectiveWorker,
  TurnResult,
} from "../model/types.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { FactoryRuntime } from "./factory-runtime.js";
import { pidAlive } from "./machine.js";
import type { Runtime } from "./runtime.js";
import { titleAgent, type TitleAgent } from "./title-model.js";
import {
  readTitle,
  titleAgainPrompt,
  titlePrompt,
  TITLE_SYSTEM_PROMPT,
} from "./title-prompt.js";

/** How many titles one process has written at once; the others wait in line. */
const AT_ONCE = 2;
/** How often the model is asked at most. */
const ATTEMPTS = 2;
/** The turn takes seconds: one that takes longer than this is given up. */
const LIMITS = { stallMs: 60_000, maxMs: 60_000 };
/** When a task is looked at again whose title could not be begun, or that another process has. */
const AGAIN_MS = 60_000;

/** A task whose title is asked for. */
interface TitleAsk {
  entry: RegisteredFactory;
  taskId: string;
  /** The factory's build, where the caller holds one. */
  prepared: FactoryRuntime | undefined;
}

/** Everything one title is written with. */
interface Writing {
  store: Store;
  taskId: string;
  request: string;
  agent: TitleAgent;
  driver: AgentDriver;
  cwd: string;
  signal: AbortSignal;
}

/** One turn: which model is asked what, in which conversation. */
interface TitleTurn {
  attempt: number;
  model: string;
  sessionKey: string;
  prompt: string;
}

const titleWorker = (adapter: string, model: string): EffectiveWorker => ({
  id: "title",
  local: false,
  role: "title",
  prompt: TITLE_SYSTEM_PROMPT,
  harness: { type: adapter, model },
  secrets: [],
  mcpServers: {},
  requiredRepos: [],
  hooks: [],
  ext: {},
});

/** The turn's transcript row and its `turn.completed`: what it cost counts in the task's cost. */
function recordTurn(
  { store, taskId }: Writing,
  turn: TitleTurn,
  result: TurnResult,
  context: EventContext,
  durationMs: number,
): void {
  const { sessionKey, attempt, prompt } = turn;
  const { text, toolCalls, resumed, sessionId, usage, stopReason, limits } =
    result;
  const row: NewTurn = {
    taskId,
    sessionKey,
    kind: "title",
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
      kind: "title",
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

/** Asks once and records the turn; the title in the answer or why it holds none, and the model that ran. */
async function askOnce(writing: Writing, turn: TitleTurn) {
  const { driver, taskId, agent, cwd, signal } = writing;
  const worker = titleWorker(agent.adapter, turn.model);
  const began = Date.now();
  const result = await driver.runTurn({
    taskId,
    kind: "title",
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
  recordTurn(writing, turn, result, context, Date.now() - began);
  const stopped = result.stopReason ?? "end_turn";
  const answer =
    stopped === "end_turn"
      ? readTitle(result.text)
      : {
          ok: false as const,
          error: `the turn did not end by itself (${stopped})`,
        };
  return { answer, model: context.model ?? turn.model };
}

/** Writes the title, or that there is none, unless the task was named meanwhile. */
function settleTitle({ store, taskId }: Writing, event: NewEvent): void {
  store.transaction(() => {
    if (!wantsTitle(store, taskId)) return;
    store.append(taskId, [event], { runId: rootRunId(taskId) });
  });
}

/** An error that may be of the model asked for: the account does not have it, or the agent refused it. */
const mayBeOfTheModel = (error: unknown): boolean =>
  error instanceof HarnessError &&
  (error.code === "config" || error.code === "protocol");

/** Asks for the title, at most twice, and records what came of it. An abort decides nothing: the turns that returned stay recorded. */
async function writeOne(writing: Writing): Promise<void> {
  const { taskId, agent, signal } = writing;
  const first = (attempt: number, model: string): TitleTurn => ({
    attempt,
    model,
    sessionKey: `${taskId}:title:${shortId("n")}`,
    prompt: titlePrompt(writing.request, shortId("request", 12)),
  });
  const [cheapest, fallback] = agent.models;
  let turn = first(1, cheapest);
  for (;;) {
    let reason: string;
    let next: TitleTurn | undefined;
    let asked = turn.attempt;
    const attempt = turn.attempt + 1;
    try {
      const { answer, model } = await askOnce(writing, turn);
      if (answer.ok) {
        const { adapter } = agent;
        return settleTitle(
          writing,
          newEvent("task.renamed", {
            name: answer.value,
            by: RUNTIME_ACTOR.kind,
            channel: RUNTIME_ACTOR.via,
            actor: RUNTIME_ACTOR,
            writtenBy: { adapter, model },
          }),
        );
      }
      reason = answer.error;
      next = { ...turn, attempt, prompt: titleAgainPrompt(reason) };
    } catch (error) {
      if (signal.aborted) return;
      reason = describeError(error);
      // Its agent was at a usage limit already, so this turn was not asked.
      if (error instanceof AgentLimitError && error.refusal === undefined)
        asked -= 1;
      if (mayBeOfTheModel(error) && fallback !== undefined)
        next = first(attempt, fallback);
    }
    if (signal.aborted) return;
    if (next === undefined || turn.attempt >= ATTEMPTS)
      return settleTitle(
        writing,
        newEvent("title.failed", { reason, attempts: asked }),
      );
    turn = next;
  }
}

/** The workers whose agents may write the task's title: of a task nobody attends, not every one (`attended.ts`). */
function workersFor(
  { store, effective, roles }: FactoryRuntime,
  taskId: string,
): Record<string, EffectiveWorker> {
  const unattended = roles?.().unattended;
  if (unattended === undefined || !isUnattended(store, taskId))
    return effective.workers;
  return Object.fromEntries(
    Object.entries(unattended.workers).filter(([, { harness }]) =>
      unattended.mayRun(harness.type),
    ),
  );
}

/** The process that wrote the claim, while it lives. */
function claimedBy(file: string): number | undefined {
  try {
    const pid = Number(readFileSync(file, "utf8"));
    return Number.isInteger(pid) && pid > 0 && pidAlive(pid) ? pid : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Takes the task's title for this process: `ofs run` and `ofs start` may both look at a task that
 * has just started, and the model is asked once. A claim of a process that is gone counts for
 * nothing. Returns whether it was taken. Called in a transaction of the store, which one process
 * has at a time: nobody takes the claim between the look at it and the write.
 */
function claim(file: string): boolean {
  if (claimedBy(file) !== undefined) return false;
  rmSync(file, { force: true });
  try {
    writeFileSync(file, String(process.pid), { flag: "wx" });
    return true;
  } catch {
    return false;
  }
}

/** The titles one runtime has written. */
export class Titles {
  private readonly runtime: Runtime;
  private readonly stopped = new AbortController();
  /** When each task may be looked at again; a task that was asked about is not. */
  private readonly notBefore = new Map<string, number>();
  private readonly line: TitleAsk[] = [];
  private readonly running = new Set<Promise<void>>();

  constructor(runtime: Runtime) {
    this.runtime = runtime;
  }

  /** Has the title written when the task wants one and it was not asked for yet. */
  write(ask: TitleAsk): void {
    const key = this.keyOf(ask);
    if (this.stopped.signal.aborted) return;
    if ((this.notBefore.get(key) ?? 0) > Date.now()) return;
    this.notBefore.set(key, Number.POSITIVE_INFINITY);
    if (!this.wanted(ask)) return;
    this.line.push(ask);
    this.next();
  }

  /** Settles when every title asked for is written or given up. */
  async settle(): Promise<void> {
    while (this.running.size > 0) await Promise.all(this.running);
  }

  /** Ends the turns that run and begins no other; settles when their processes are gone. */
  async stop(): Promise<void> {
    this.stopped.abort();
    this.line.length = 0;
    await this.settle();
  }

  private readonly keyOf = ({ entry, taskId }: TitleAsk) =>
    `${entry.id}/${taskId}`;

  private wanted({ entry, taskId }: TitleAsk): boolean {
    const store = this.runtime.store(entry);
    const task = store.getTask(taskId);
    return (
      task !== undefined &&
      !TERMINAL_STATUSES.includes(task.status) &&
      wantsTitle(store, taskId)
    );
  }

  private next(): void {
    while (this.running.size < AT_ONCE) {
      const ask = this.line.shift();
      if (ask === undefined) return;
      const run: Promise<void> = this.begin(ask)
        // The factory cannot be read, or the disk refused: the task's own run says so.
        .catch(() => this.later(ask))
        .finally(() => {
          this.running.delete(run);
          this.next();
        });
      this.running.add(run);
    }
  }

  private later(ask: TitleAsk): void {
    this.notBefore.set(this.keyOf(ask), Date.now() + AGAIN_MS);
  }

  /** Claims the title, and gives the claim back when it is done. */
  private async begin(ask: TitleAsk): Promise<void> {
    const { entry, taskId } = ask;
    const store = this.runtime.store(entry);
    const folder = join(store.paths.dir, "title");
    mkdirSync(folder, { recursive: true });
    const file = join(folder, `${taskId}.pid`);
    // It may have been named while it stood in line, by the process that had the claim too.
    const taken = store.transaction(() =>
      this.wanted(ask) ? claim(file) : undefined,
    );
    if (taken === undefined) return;
    if (!taken) return this.later(ask);
    try {
      await this.withBuild(ask, join(folder, taskId));
    } finally {
      rmSync(file, { force: true });
    }
  }

  private async withBuild(ask: TitleAsk, cwd: string): Promise<void> {
    const { entry, taskId, prepared } = ask;
    if (prepared !== undefined) return this.inFolder(prepared, taskId, cwd);
    const use = await this.runtime.useFor(entry, taskId);
    try {
      await this.inFolder(use.build, taskId, cwd);
    } finally {
      await use.done();
      await this.runtime.releaseIdle(entry);
    }
  }

  private async inFolder(
    prepared: FactoryRuntime,
    taskId: string,
    cwd: string,
  ): Promise<void> {
    const { store, effective, createDriver } = prepared;
    const { signal } = this.stopped;
    const task = store.getTask(taskId);
    const agent = titleAgent(
      { foreman: effective.foreman, workers: workersFor(prepared, taskId) },
      this.runtime.config(),
      this.runtime.env,
    );
    if (!task || !agent || !createDriver || signal.aborted) return;
    // A process that died may have left it.
    rmSync(cwd, { recursive: true, force: true });
    mkdirSync(cwd);
    // Its own driver: the sessions are of no use to the task, and the process ends with the title.
    const own = createDriver(new MemorySessionTable());
    const driver = new LimitedDriver(own, store);
    const { request } = task;
    try {
      await writeOne({ store, taskId, request, agent, driver, cwd, signal });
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
}
