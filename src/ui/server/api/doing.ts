/**
 * What happens in a task at this moment (`TaskRowView.doing`, `task-now.ts`): what the
 * log says of its step, which the factory's index has folded, and what is in no log: the calls of
 * the turn under way, the machine's work pool, and whether a runner is there. A list reads each of
 * those once, however many tasks it has.
 */
import { factoryDefaults, stageSettings } from "../../../exec/config.js";
import { onlyOnRequest } from "../../../exec/edge-gate.js";
import { factoryCopy } from "../../../exec/factory-copy.js";
import { factoryState } from "../../../exec/factory-digest.js";
import { BlueprintIndex } from "../../../exec/graph.js";
import { landingStages } from "../../../exec/intervention-landing.js";
import { leaseHeld } from "../../../exec/lease.js";
import { limitWaitOf } from "../../../exec/limit-wait.js";
import type { GateRecord, Store, TaskRecord } from "../../../exec/store.js";
import type { ToolCallRecord } from "../../../model/types.js";
import type { OpenTurn } from "../../../numbers/index.js";
import { poolNow, type PoolStatus } from "../../../runtime/work-status.js";
import { titleOf, type UiContext } from "../context.js";
import type { FactoryIndex } from "../index-cache.js";
import type { DoingFacts } from "./doing-facts.js";
import type { AgainView, CallNowView, TaskDoingView } from "./doing-types.js";
import { leftSince } from "./run-times.js";

/** What is read once for all the tasks of an answer, and only when one of them needs it. */
export interface Moment {
  readonly pool: () => PoolStatus | undefined;
  /** An `ofs start` process is there. */
  readonly runner: () => boolean;
  readonly calls: (store: Store) => ReadonlyMap<string, ToolCallRecord[]>;
}

/** `read` once, at the first call. */
function once<T>(read: () => T): () => T {
  let known: { readonly value: T } | undefined;
  return () => (known ??= { value: read() }).value;
}

export function momentOf(ctx: UiContext): Moment {
  const calls = new Map<Store, ReadonlyMap<string, ToolCallRecord[]>>();
  return {
    pool: once(() => poolNow(ctx.home.home)),
    runner: once(() => ctx.home.machine().runtimeProcess?.alive ?? false),
    calls: (store) => {
      const known = calls.get(store) ?? store.newestCalls();
      calls.set(store, known);
      return known;
    },
  };
}

/** What a task's own factory says of its stages. */
interface Stages {
  readonly landing: ReadonlySet<string>;
  /** The checks of each stage in their order, and how many turns a visit of it has at most. */
  readonly checks: ReadonlyMap<
    string,
    { readonly names: readonly string[]; readonly attempts: number }
  >;
  /** The gates that open without a worker asking for them (`gateKey`). */
  readonly ownGates: ReadonlySet<string>;
}

const NO_STAGES: Stages = {
  landing: new Set(),
  checks: new Map(),
  ownGates: new Set(),
};

const gateKey = (stage: string, gate: string) => JSON.stringify([stage, gate]);

/** By the digest of the factory: a copy never changes. */
const known = new WeakMap<Store, Map<string, Stages>>();

/** Read from the runtime's own copy; a factory this version cannot read says nothing of its stages. */
function readStages(store: Store, digest: string): Stages {
  try {
    const factory = factoryCopy(store, digest);
    if (factory?.blueprint === undefined) return NO_STAGES;
    const stages = new BlueprintIndex(factory.blueprint).allStages();
    const defaults = factoryDefaults(factory);
    return {
      landing: landingStages(stages),
      checks: new Map(
        stages.map((stage) => {
          const { checks, maxAttempts } = stageSettings(stage, defaults);
          return [
            stage.name,
            {
              names: checks.map(({ name }) => name),
              attempts: maxAttempts + 1,
            },
          ];
        }),
      ),
      ownGates: new Set(
        stages.flatMap((stage) =>
          stage.gates
            .filter((gate) => !onlyOnRequest(gate))
            .map((gate) => gateKey(stage.name, gate.name)),
        ),
      ),
    };
  } catch {
    return NO_STAGES;
  }
}

function stagesOf(store: Store, taskId: string): Stages {
  const { digest } = factoryState(store, taskId);
  if (digest === undefined) return NO_STAGES;
  const ofStore = known.get(store) ?? new Map<string, Stages>();
  known.set(store, ofStore);
  const stages = ofStore.get(digest) ?? readStages(store, digest);
  ofStore.set(digest, stages);
  return stages;
}

/**
 * Whether the task's own factory opens this gate without a worker asking for it, as it does the gate
 * before a change is shipped; false where its factory cannot be read.
 */
export const opensByItself = (
  store: Store,
  { taskId, stage, gate }: Pick<GateRecord, "taskId" | "stage" | "gate">,
): boolean => stagesOf(store, taskId).ownGates.has(gateKey(stage, gate));

const LONGEST = 160;

/** The first line of a text, cut where it is longer than a line can show. */
function lineOf(text: string, longest = LONGEST): string {
  const line = text.trim().split("\n", 1)[0] ?? "";
  return line.length > longest ? `${line.slice(0, longest - 1)}…` : line;
}

const callView = (call: ToolCallRecord): CallNowView => ({
  kind: call.kind,
  what: lineOf(call.command ?? call.title),
  ...(call.startedAt !== undefined && { at: call.startedAt }),
  ...(call.endedAt !== undefined && { endedAt: call.endedAt }),
});

/** A call that still runs says more than one that began after it and has ended. */
const callNow = (calls: readonly ToolCallRecord[]) =>
  calls.find((one) => one.startedAt !== undefined && !one.endedAt) ?? calls[0];

export interface Asked {
  readonly store: Store;
  readonly task: TaskRecord;
  readonly index: FactoryIndex;
  readonly moment: Moment;
  readonly now: number;
}

/** Why the worker has this turn: a check that failed, or what sent the work back to it. */
function againOf(asked: Asked, turn: OpenTurn): AgainView | undefined {
  const { store, task, index } = asked;
  const { stage, visit, attempt } = turn;
  const { failed, sentBack } = index.doing.get(task.id) ?? {};
  if (stage === undefined) return undefined;
  const own =
    failed?.stage === stage &&
    failed.visit === visit &&
    failed.attempt + 1 === attempt;
  const check = own ? failed : sentBack;
  if (check !== undefined && "name" in check) {
    const of = stagesOf(store, task.id).checks.get(stage)?.attempts;
    return {
      kind: "check",
      name: check.name,
      attempt,
      ...(of !== undefined && { of }),
    };
  }
  return check;
}

function agentAt(asked: Asked, turn: OpenTurn): TaskDoingView {
  const { store, task, index, moment } = asked;
  const { stage = "", kind, startedAt, worker, adapter, model } = turn;
  const call = callNow(moment.calls(store).get(task.id) ?? []);
  const round = index.doing.get(task.id)?.reviews.get(stage)?.size;
  const own = kind === "stage";
  const again = own && round === undefined ? againOf(asked, turn) : undefined;
  return {
    kind: "agent",
    since: startedAt,
    ...(worker !== undefined && { worker }),
    ...(adapter !== undefined && { adapter }),
    ...(model !== undefined && { model }),
    ...(call !== undefined && { call: callView(call) }),
    ...(own && round !== undefined && round > 0 && { round }),
    ...(again !== undefined && { again }),
  };
}

/** The shipped landing and early checks say what they wait for in these words (docs/delivery.md). */
const AGAIN = [
  /^early checks: a failed job runs again: (?<jobs>.+)$/,
  /^landing: checks failed once on (?<jobs>.+); running them again$/,
];
const PULL_CHECKS =
  /^(?:early checks: |landing: (?:checks |took in .+, checks running again$))/;
const BEHIND =
  /^landing: (?:another change is landing|a task that mends the base goes first)(?: \(task (?<task>[\w-]+)\))?$/;
const A_PERSON = /^waiting: a person must merge /;

/** What a command that waits to be run again waits for, from its own words. */
function waitAt(
  asked: Asked,
  wait: NonNullable<NonNullable<DoingFacts["command"]>["wait"]>,
): TaskDoingView {
  const { store, index } = asked;
  const { since, note = "" } = wait;
  if (A_PERSON.test(note)) return { kind: "merge", since };
  const jobs = AGAIN.flatMap(
    (words) => words.exec(note)?.groups?.["jobs"] ?? [],
  )[0];
  if (jobs !== undefined)
    return { kind: "pull-checks", since, again: lineOf(jobs) };
  if (PULL_CHECKS.test(note)) return { kind: "pull-checks", since };
  const behind = BEHIND.exec(note);
  if (behind !== null) {
    const id = behind.groups?.["task"];
    const other = id === undefined ? undefined : store.getTask(id);
    const after =
      other && (index.task(other.id).name ?? titleOf(other.request));
    return {
      kind: "land-wait",
      since,
      ...(after !== undefined && { after }),
    };
  }
  if (note.startsWith("landing: "))
    return {
      kind: "land-wait",
      since,
      note: lineOf(note.slice("landing: ".length)),
    };
  return {
    kind: "command",
    since,
    ...(note !== "" && { note: lineOf(note) }),
  };
}

/**
 * A command that waits is started again and again to look whether it may go on, and mostly ends at
 * once: until its run has lasted this long, it still waits for what it said last.
 */
const LOOKS_MS = 10_000;

function commandAt(asked: Asked, stage: string): TaskDoingView | undefined {
  const { store, task, index, moment, now } = asked;
  const command = index.doing.get(task.id)?.command;
  if (command?.stage !== stage) return undefined;
  const { startedAt: since, wait } = command;
  const lands = stagesOf(store, task.id).landing.has(stage);
  if (lands) {
    const checking = moment
      .pool()
      ?.holders.some(({ taskId, units }) => taskId === task.id && units > 0);
    if (checking) return { kind: "landing", since, checking };
  }
  return wait === undefined || now - Date.parse(since) > LOOKS_MS
    ? { kind: lands ? "landing" : "command", since }
    : waitAt(asked, wait);
}

/** A check or a command that waits for the machine; what an agent runs by `ofs exec` is its own. */
function machineAt(asked: Asked, agent: boolean): TaskDoingView | undefined {
  const { task, moment, now } = asked;
  if (agent) return undefined;
  const waiter = moment
    .pool()
    ?.waiters.find(({ taskId }) => taskId === task.id);
  return (
    waiter && {
      kind: "machine",
      since: new Date(now - waiter.forMs).toISOString(),
      next: lineOf(waiter.label.replace(/^(?:check|command) /, "")),
    }
  );
}

/** The checks of a stage: which one runs, and how many are done. */
function checksAt(
  { store, task }: Asked,
  stage: string,
  { index: done = 0, since }: NonNullable<DoingFacts["step"]>,
): TaskDoingView | undefined {
  const names = stagesOf(store, task.id).checks.get(stage)?.names;
  if (names === undefined) return { kind: "checks", since, done };
  const name = names[done];
  return name === undefined
    ? undefined
    : { kind: "checks", since, name, done, of: names.length };
}

/** What the runtime itself does, by the step the log said last. */
function stepAt(asked: Asked): TaskDoingView | undefined {
  const { task, index } = asked;
  const step = index.doing.get(task.id)?.step;
  if (step === undefined) return undefined;
  const { kind, stage, since } = step;
  if (kind === "command" && stage !== undefined) return commandAt(asked, stage);
  if (kind === "checks" && stage !== undefined)
    return checksAt(asked, stage, step);
  return index.pulls.get(task.id)?.landed === undefined
    ? undefined
    : { kind: "landed", since };
}

/** What says whether a runner is there for a task. */
type Runnable = Pick<Asked, "store" | "task"> & {
  readonly moment: Pick<Moment, "runner">;
};

/** Whether no runner is there to go on with a task that has not ended, whatever it waits for. */
export function withoutRunner({ store, task, moment }: Runnable): boolean {
  if (moment.runner()) return false;
  if (task.status !== "running") return true;
  // `ofs run` runs a task without an `ofs start`: whoever holds the task is its runner.
  return !leaseHeld(store, task.id);
}

function runningAt(asked: Asked): TaskDoingView | undefined {
  const { store, task, index } = asked;
  if (withoutRunner(asked)) {
    const since = leftSince(store, task.id);
    return { kind: "offline", ...(since !== undefined && { since }) };
  }
  const { openTurn } = index.task(task.id);
  const waits = machineAt(asked, openTurn !== undefined);
  if (waits !== undefined) return waits;
  return openTurn === undefined ? stepAt(asked) : agentAt(asked, openTurn);
}

function waitingAt(asked: Asked): TaskDoingView | undefined {
  const { store, task, index } = asked;
  const wait = index.doing.get(task.id)?.command?.wait;
  const waits = wait && waitAt(asked, wait);
  // A person merges with or without a runner.
  if (withoutRunner(asked))
    return waits?.kind === "merge" ? waits : { kind: "offline" };
  const limited = limitWaitOf(store, task);
  const since = index.task(task.id).statusSince;
  if (limited !== undefined && since !== undefined) {
    const { harness: adapter, what, resetsAt } = limited;
    return {
      kind: "limit",
      since,
      adapter,
      what,
      ...(resetsAt !== undefined && { resetsAt }),
    };
  }
  return waits;
}

function gateAt({ store, task }: Asked): TaskDoingView | undefined {
  const [gate] = store.listGates({ taskId: task.id, status: "open" });
  return (
    gate && {
      kind: "gate",
      since: new Date(gate.createdAt).toISOString(),
      question: lineOf(gate.prompt, 300),
    }
  );
}

/** The check that ended it: the last that did not pass, in the last attempt it had. */
function failedAt({ task, index }: Asked): TaskDoingView | undefined {
  const { failed, step } = index.doing.get(task.id) ?? {};
  if (failed === undefined || step?.kind !== "turn") return undefined;
  const { stage, visit, attempt, name } = failed;
  const last =
    step.stage === stage &&
    step.visit === visit &&
    step.attempt === attempt + 1 &&
    task.failureReason?.includes(`gave up after ${attempt} attempts`);
  return last === true
    ? { kind: "check-failed", name, attempts: attempt }
    : undefined;
}

/** What happens in the task now; undefined where the runtime records nothing of it. */
export function doingOf(asked: Asked): TaskDoingView | undefined {
  const { task, index } = asked;
  switch (task.status) {
    case "queued":
      return withoutRunner(asked) ? { kind: "offline" } : undefined;
    case "running":
      return runningAt(asked);
    case "waiting_retry":
      return waitingAt(asked);
    case "waiting_gate":
      return gateAt(asked);
    case "failed":
      return failedAt(asked);
    case "cancelled": {
      const cancelled = index.doing.get(task.id)?.cancelled;
      return cancelled && { kind: "cancelled", ...cancelled };
    }
    case "completed":
      return undefined;
  }
}

/**
 * Whether a task that is under way waits before it runs its step again, and for whom: `person` where
 * somebody must merge its pull request, else `step` (the forge, the landing slot, a time). A run that
 * only looks whether it may go on waits too. The page has the same rule for the same facts (`waitOf`
 * in `app/src/data/under-way.ts`), so a count and the list it leads to agree.
 */
export function waitOf(asked: Asked): "person" | "step" | undefined {
  const { status } = asked.task;
  if (status !== "running" && status !== "waiting_retry") return undefined;
  const doing = doingOf(asked);
  if (doing?.kind === "merge") return "person";
  if (status === "waiting_retry") return "step";
  switch (doing?.kind) {
    case "land-wait":
    case "pull-checks":
      return "step";
    case "command":
      return doing.note === undefined ? undefined : "step";
    default:
      return undefined;
  }
}
