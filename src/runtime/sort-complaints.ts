/**
 * Has a small model sort a factory's new complaints (docs/complaints.md, "Sorting"), beside the
 * tasks of `ofs start`: one short turn without tools, at most once an hour. No task waits for it, it
 * holds no slot, and whatever goes wrong with it leaves the list as the rule made it. One runner is
 * on for a home at a time, so nobody else asks.
 */
import { join } from "node:path";
import { COMPLAINT_EVENTS } from "../complaints/groups.js";
import { placeAnswer, sortWork } from "../complaints/sort.js";
import {
  readSortAnswer,
  SORT_SYSTEM_PROMPT,
  sortPrompt,
  type SortWork,
} from "../complaints/sort-prompt.js";
import {
  newEvent,
  type EventContext,
  type NewEvent,
  type PayloadMap,
} from "../exec/events.js";
import { rootRunId, shortId } from "../exec/ids.js";
import { AgentLimitError, type LimitedDriver } from "../exec/limited-driver.js";
import type { Store } from "../exec/store.js";
import { reportedContext } from "../exec/turn-cost.js";
import { describeError } from "../harness/errors.js";
import type { EffectiveWorker, TurnRequest } from "../model/types.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { Runtime } from "./runtime.js";
import {
  inEmptyFolder,
  mayBeOfTheModel,
  unattendedWorkers,
} from "./small-model.js";
import { titleAgent, type TitleAgent } from "./title-model.js";

/** How often a factory with nothing to sort is looked at, at most. */
const LOOK_MS = 60_000;
/** When it is looked at again after a model could not be asked. */
const AGAIN_MS = 10 * 60_000;
/** A long list is answered in a minute or two: a turn that takes longer than this is given up. */
const LIMITS = { stallMs: 120_000, maxMs: 180_000 };

/** The runner's loop, as the sorter needs it. */
interface Loop {
  stop: AbortSignal;
  log: (line: string) => void;
  wake: () => void;
}

/** What one factory's last look found. */
interface Known {
  /** The last event of its log then, when there was nothing to sort. */
  idleAt: number | undefined;
  /** When it is looked at again, in ms. */
  again: number;
}

const sortWorker = (adapter: string, model: string): EffectiveWorker => ({
  id: "complaints",
  local: false,
  role: "complaints",
  prompt: SORT_SYSTEM_PROMPT,
  harness: { type: adapter, model },
  secrets: [],
  mcpServers: {},
  requiredRepos: [],
  hooks: [],
  ext: {},
});

const workIn = (store: Store): SortWork | undefined =>
  sortWork(store.factoryEventsOf(COMPLAINT_EVENTS));

/** The task whose complaint is the newest of the work: its log holds the sorting. */
function taskOf({ complaints, groups }: SortWork): string {
  const reports = [
    ...complaints,
    ...groups.flatMap((group) => group.reports.slice(-1)),
  ];
  return reports.toSorted((a, b) => b.seq - a.seq)[0]?.taskId ?? "";
}

/** One sorting: with what, and in which task's log. */
interface Sorting {
  store: Store;
  driver: LimitedDriver;
  agent: TitleAgent;
  taskId: string;
  cwd: string;
  signal: AbortSignal;
}

const append = (
  { store, taskId }: Sorting,
  event: NewEvent,
  context: EventContext,
) => store.append(taskId, [event], context);

/** Asks one model and records what came of it. Throws when it gave no answer. */
async function askModel(
  sorting: Sorting,
  model: string,
  work: SortWork,
): Promise<string> {
  const { store, driver, agent, taskId, cwd, signal } = sorting;
  const worker = sortWorker(agent.adapter, model);
  const prompt = sortPrompt(work, shortId("complaints", 12));
  const request: TurnRequest = {
    taskId,
    kind: "sort",
    worker,
    sessionKey: `${taskId}:complaints:${shortId("n")}`,
    cwd,
    prompt,
    meta: {},
    limits: LIMITS,
    signal,
  };
  const began = Date.now();
  const result = await driver.runTurn(request);
  const context = reportedContext(
    {
      runId: rootRunId(taskId),
      worker: worker.id,
      adapter: agent.adapter,
      model,
    },
    result,
  );
  const stopped = result.stopReason ?? "end_turn";
  const answer =
    stopped === "end_turn"
      ? readSortAnswer(result.text, work)
      : {
          ok: false as const,
          error: `the turn did not end by itself (${stopped})`,
        };
  return store.transaction(() => {
    const turn: Omit<PayloadMap["complaint.sorted"], "groups"> = {
      prompt: store.putText(prompt),
      reply: store.putText(result.text),
      durationMs: Date.now() - began,
    };
    if (result.usage !== undefined) turn.usage = result.usage;
    if (!answer.ok) {
      const payload = { reason: answer.error, ...turn };
      append(sorting, newEvent("complaint.sort_failed", payload), context);
      return `not sorted: ${answer.error}`;
    }
    const events = store.factoryEventsOf(COMPLAINT_EVENTS);
    const groups = placeAnswer(answer.value, work, events);
    const payload = { groups, ...turn };
    append(sorting, newEvent("complaint.sorted", payload), context);
    const placed = groups.flatMap(({ complaints }) => complaints);
    return `${placed.length} of ${work.complaints.length} sorted`;
  });
}

/**
 * Asks once, and a second model only when the account does not have the first. Returns the line for
 * the log. A stop leaves the sorting without an end, and the next runner makes it again.
 */
async function sortOnce(sorting: Sorting): Promise<string | undefined> {
  const { store, driver, agent, taskId, signal } = sorting;
  const [cheapest, fallback] = agent.models;
  const worker = sortWorker(agent.adapter, cheapest);
  // Throws while the agent is at its usage limit: nothing is asked then, nor recorded.
  driver.admit({ kind: "sort", worker, taskId, sessionKey: "" });
  const context = {
    runId: rootRunId(taskId),
    worker: worker.id,
    adapter: agent.adapter,
    model: cheapest,
  };
  const work = store.transaction(() => {
    const now = workIn(store);
    if (now === undefined || now.at > store.now()) return undefined;
    const complaints = now.complaints.map(({ id }) => id);
    const payload = { complaints, left: now.left };
    append(sorting, newEvent("complaint.sort_started", payload), context);
    return now;
  });
  if (work === undefined) return undefined;
  try {
    try {
      return await askModel(sorting, cheapest, work);
    } catch (error) {
      if (signal.aborted || fallback === undefined || !mayBeOfTheModel(error))
        throw error;
      return await askModel(sorting, fallback, work);
    }
  } catch (error) {
    if (signal.aborted) return undefined;
    const reason = describeError(error);
    append(sorting, newEvent("complaint.sort_failed", { reason }), context);
    return `not sorted: ${reason}`;
  }
}

/** Sorts the complaints of the factories one runner serves. */
export class ComplaintSorter {
  private readonly runtime: Runtime;
  private readonly loop: Loop;
  private readonly known = new Map<string, Known>();
  private readonly running = new Map<string, Promise<void>>();

  constructor(runtime: Runtime, loop: Loop) {
    this.runtime = runtime;
    this.loop = loop;
  }

  /** Sortings that run now. */
  get busy(): number {
    return this.running.size;
  }

  async settle(): Promise<void> {
    await Promise.allSettled(this.running.values());
  }

  /** Begins a sorting when one is due. Returns at once and never throws. */
  look(entry: RegisteredFactory, store: Store): void {
    if (!this.runtime.asksSmallModel || this.loop.stop.aborted) return;
    if (this.running.has(entry.id)) return;
    try {
      const work = this.due(entry, store);
      if (work === undefined) return;
      const run = this.sort(entry, store, taskOf(work))
        .catch((error: unknown) => this.later(entry, store, error))
        .finally(() => {
          this.running.delete(entry.id);
          this.loop.wake();
        });
      this.running.set(entry.id, run);
    } catch (error) {
      this.later(entry, store, error);
    }
  }

  /** What is to be sorted now. The log is read only when it has grown, and at most once a minute. */
  private due(entry: RegisteredFactory, store: Store): SortWork | undefined {
    const known = this.known.get(entry.id);
    const now = store.now();
    const seq = store.maxSeq();
    if (known !== undefined && (known.again > now || known.idleAt === seq))
      return undefined;
    const work = workIn(store);
    if (work !== undefined && work.at <= now) return work;
    this.known.set(entry.id, {
      idleAt: work === undefined ? seq : undefined,
      again: work?.at ?? now + LOOK_MS,
    });
    return undefined;
  }

  private later(entry: RegisteredFactory, store: Store, error: unknown): void {
    this.known.set(entry.id, {
      idleAt: undefined,
      again: store.now() + AGAIN_MS,
    });
    if (error instanceof AgentLimitError) return;
    this.loop.log(
      `complaints of ${entry.name} not sorted: ${describeError(error)}`,
    );
  }

  /** On the copy of the factory that the newest complaint's task ran on: this machine could run that. */
  private async sort(
    entry: RegisteredFactory,
    store: Store,
    taskId: string,
  ): Promise<void> {
    const { runtime, loop } = this;
    const use = await runtime.useFor(entry, taskId);
    try {
      const { effective, createDriver } = use.build;
      const workers = unattendedWorkers(use.build);
      const agent = titleAgent(
        { foreman: effective.foreman, workers },
        runtime.config(),
        runtime.env,
      );
      if (agent === undefined || createDriver === undefined)
        throw new Error("no agent may be asked");
      const cwd = join(store.paths.dir, "complaints", taskId);
      const { stop: signal } = loop;
      if (signal.aborted) return;
      await inEmptyFolder(use.build, createDriver, cwd, async (driver) => {
        const sorting = { store, driver, agent, taskId, cwd, signal };
        const said = await sortOnce(sorting);
        if (said !== undefined)
          loop.log(`complaints of ${entry.name}: ${said}`);
      });
    } finally {
      await use.done();
      await runtime.releaseIdle(entry);
    }
  }
}
