/**
 * Whether the tasks of a factory's queue would only wait for an agent at its usage limit
 * (docs/queue.md, "When starting does not help"). One task that waits is enough: it goes on by
 * itself, and tries first when the limit is over.
 */
import { runsCommand } from "../documents/stage.js";
import type { LimitWait } from "../exec/agent-limits.js";
import { awaited, limitWaitOf, limitWords } from "../exec/limit-wait.js";
import type { Store } from "../exec/store.js";
import type { MachineRoles } from "../exec/task-roles.js";
import type { EffectiveWorker, Scope } from "../model/types.js";
import { isReview } from "../review/policy.js";
import type { FactoryRuntime } from "./factory-runtime.js";
import type { Desk } from "./queue-desk.js";
import { FactoryNotRunnableError, type Runtime } from "./runtime.js";

/** The agents of which any may do a piece of work: the reviewers of a role, or the one of a worker. */
type Agents = readonly { harness: string; agent: string }[];

/** A task that waits at a limit: the worker whose turn it was, and the agents it waits for. */
interface Waiting {
  worker: string | undefined;
  agents: ReturnType<typeof awaited>;
}

/** Who takes the turns of the stages, and whether they are reviews. A command stage has none. */
function turnsIn(scope: Scope): { worker: string; reviews: boolean }[] {
  return Object.values(scope.stages).flatMap((stage) => {
    if (stage.kind === "scope") return turnsIn(stage.scope);
    if (runsCommand(stage)) return [];
    return [{ worker: stage.worker, reviews: isReview(stage) }];
  });
}

function waitingIn(store: Store): Waiting[] {
  return store.listTasks({ status: "waiting_retry" }).flatMap((task) => {
    // A paused one goes on for no limit that is over: it waits for a person.
    if (store.pauses.of(task.id) !== undefined) return [];
    const limited = limitWaitOf(store, task);
    if (limited === undefined) return [];
    const { worker } = store.eventsOf(task.id, ["turn.limited"]).at(-1) ?? {};
    return [{ worker, agents: awaited(limited) }];
  });
}

/** What a task that starts now would ask, by the blueprint and the machine's roles as they are now. */
function agentsNeeded(
  { effective, driver, roles }: FactoryRuntime,
  waiting: readonly Waiting[],
): Agents[] {
  const now = roles?.();
  // Nobody attends a task of the queue (`src/exec/attended.ts`).
  const { workers, review }: Partial<MachineRoles> = now?.unattended ??
    now ?? { workers: effective.workers };
  const agentOf = (worker: EffectiveWorker) => ({
    harness: worker.harness.type,
    agent: driver.limitKey?.(worker) ?? worker.harness.type,
  });
  const { blueprint } = effective;
  const turns = blueprint === undefined ? [] : turnsIn(blueprint.root);
  const needed = turns.flatMap(({ worker: name, reviews }): Agents[] => {
    const worker = workers?.[name];
    if (worker === undefined) return [];
    const may = reviews ? review?.reviewersOf(worker) : undefined;
    return [(may ?? [worker]).map(agentOf)];
  });
  // A turn of the foreman or of a judge is of no stage's worker: a task that waits for one says so.
  const others = waiting
    .filter(({ worker }) => turns.every((turn) => turn.worker !== worker))
    .map(({ worker: name = "", agents }): Agents => {
      const worker = workers?.[name];
      return worker === undefined ? agents : [agentOf(worker)];
    });
  return [...needed, ...others];
}

/** Whether a task the queue started is still on its way to the limit, so that another would only join it. */
function isOnItsWay(store: Store, waits: readonly LimitWait[]): boolean {
  const due = Math.min(...waits.map(({ dueAt }) => dueAt));
  const since = Math.max(...waits.map((wait) => wait.since));
  return (["queued", "running"] as const)
    .flatMap((status) => store.listTasks({ status }))
    .some(
      ({ id, createdAt }) =>
        (due > store.now() || createdAt >= since) &&
        store.pauses.of(id) === undefined &&
        store.lastSeqOf(id, "queue.started") > 0,
    );
}

/** Which limit a queued task would wait at that another task waits at already; undefined for none. */
export async function limitOfQueue(
  runtime: Runtime,
  { entry, store }: Desk,
): Promise<string | undefined> {
  const { agentLimits } = store;
  if (!agentLimits.any()) return undefined;
  let build: FactoryRuntime;
  try {
    const read = { withState: false, fetch: false };
    build = await runtime.prepare(
      entry,
      await runtime.source(entry, undefined, read),
    );
  } catch (error) {
    // The start says what is wrong with the factory.
    if (error instanceof FactoryNotRunnableError) return undefined;
    throw error;
  }
  const waiting = waitingIn(store);
  for (const agents of agentsNeeded(build, waiting)) {
    const waits = agents.flatMap(
      ({ agent }) => agentLimits.standing(agent) ?? [],
    );
    const [first, ...others] = agents.map((one, at) => ({
      ...one,
      what: waits[at]?.what ?? "",
    }));
    if (first === undefined || waits.length < agents.length) continue;
    const isAwaited = waiting.some((one) =>
      one.agents.some(({ agent }) => agents.some((own) => own.agent === agent)),
    );
    if (isAwaited || isOnItsWay(store, waits))
      return `it waits for a usage limit: ${limitWords(store, others.length > 0 ? { ...first, others } : first)}`;
  }
  return undefined;
}
