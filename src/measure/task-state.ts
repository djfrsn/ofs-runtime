import type { TaskCheck } from "../exec/events/benchmark.js";
import type { OfsEvent, PayloadMap } from "../exec/events.js";
import type { Store } from "../exec/store.js";
import { queuedAfter, readBenchRun, type BenchAttempt } from "./bench-run.js";
import { benchRunDir } from "./paths.js";
import type { TaskToCheck } from "./task-check.js";
import type {
  TaskCheckName,
  TaskCheckState,
  TaskState,
} from "./task-state-types.js";
import { keptRecord } from "./trial-keep.js";

/**
 * How a benchmark task stands on its five checks, read from the events of the benchmark store and
 * the try-outs of its suite. Only what was found of the task as it is now counts: a changed file or
 * a changed exam is another version, which has passed nothing. Reads only.
 */

type Decided = PayloadMap["bench.task.decided"];

const EVENTS = [
  "bench.task.checked",
  "bench.task.read",
  "bench.task.decided",
] as const;

const SAYS = {
  names: {
    open: "not looked for yet",
    passed: "the names the exam needs are given",
  },
  exam: {
    open: "not run yet",
    passed:
      "fails before the real change and passes after it, three times each",
  },
  faults: { open: "not tried yet", passed: "" },
  request: { open: "no model has compared it with the exam yet", passed: "" },
  trial: { open: "no try-out ran it yet", passed: "" },
} satisfies Record<TaskCheckName, { open: string; passed: string }>;

function byCode(
  check: TaskCheck,
  event: PayloadMap["bench.task.checked"] | undefined,
): TaskCheckState {
  if (event === undefined)
    return { check, state: "open", text: SAYS[check].open };
  if (!event.passed)
    return { check, state: "failed", text: event.problems.join("; ") };
  const { faults } = event;
  if (faults === undefined)
    return { check, state: "passed", text: SAYS[check].passed };
  const { noticed, through } = faults;
  return {
    check,
    state: "passed",
    text: `the exam noticed ${noticed.length} of ${noticed.length + through.length} faults${through.length === 0 ? "" : `; not those in ${through.join(", ")}`}`,
  };
}

const counted = (count: number, one: string): string =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

function byPerson(
  read: PayloadMap["bench.task.read"] | undefined,
  decided: Decided | undefined,
): TaskCheckState {
  const check = "request";
  if (read === undefined)
    return { check, state: "open", text: SAYS[check].open };
  if (decided === undefined) {
    const { examAsks, requestAsks } = read;
    const found =
      examAsks.length + requestAsks.length === 0
        ? `${read.model} found no gap`
        : `${read.model} found ${counted(examAsks.length, "thing")} the exam asks for and the request does not say, and ${requestAsks.length} the other way round`;
    return {
      check,
      state: "decide",
      text: `${found}, and no person has decided on it`,
    };
  }
  const { accepted, reason } = decided;
  return accepted
    ? { check, state: "passed", text: `accepted by a person: ${reason}` }
    : { check, state: "failed", text: `left out by a person: ${reason}` };
}

/** The version of the task the trial ran, when it came to a grade. */
function gradedVersion(
  store: Store,
  runId: string,
  { index, ended }: BenchAttempt,
): string | undefined {
  if (ended?.outcome !== "pass" && ended?.outcome !== "fail") return undefined;
  const record = keptRecord(benchRunDir(store.paths, runId), index);
  return record?.exam?.notRun === undefined
    ? record?.versions?.task
    : undefined;
}

/** The configurations of the suite's try-outs that ran each version of a task to its grade. */
function tryOuts(store: Store, suite: string): Map<string, Set<string>> {
  const tried = new Map<string, Set<string>>();
  for (const { runId } of queuedAfter(store, 0)) {
    const run = readBenchRun(store, runId);
    if (run?.plan.kind !== "try-out" || run.plan.suite.slug !== suite) continue;
    for (const attempt of run.attempts) {
      const { configuration } = attempt;
      const version = gradedVersion(store, runId, attempt);
      if (version === undefined) continue;
      const by = tried.get(version) ?? new Set();
      tried.set(version, by.add(configuration));
    }
  }
  return tried;
}

interface LastEvents {
  checked: Partial<Record<TaskCheck, PayloadMap["bench.task.checked"]>>;
  read?: PayloadMap["bench.task.read"];
  decided?: Decided;
}

/** The last event of each kind about one version of a task. */
function lastOf(events: readonly OfsEvent[], about: TaskToCheck) {
  const last: LastEvents = { checked: {} };
  for (const event of events) {
    if (
      event.type !== "bench.task.checked" &&
      event.type !== "bench.task.read" &&
      event.type !== "bench.task.decided"
    )
      continue;
    const { suite, task, version } = event.payload;
    if (
      suite !== about.suite ||
      task !== about.task.slug ||
      version !== about.version
    )
      continue;
    if (event.type === "bench.task.checked")
      last.checked[event.payload.check] = event.payload;
    else if (event.type === "bench.task.decided") last.decided = event.payload;
    else {
      last.read = event.payload;
      // A new list is a new question.
      delete last.decided;
    }
  }
  return last;
}

/** How each of the tasks stands. Without a store nothing was ever checked. */
export function taskStates(
  store: Store | undefined,
  tasks: readonly TaskToCheck[],
): TaskState[] {
  const events = store?.factoryEventsOf([...EVENTS]) ?? [];
  const tried = new Map<string, Map<string, Set<string>>>();
  return tasks.map((about) => {
    const { suite, task, version } = about;
    if (store !== undefined && !tried.has(suite))
      tried.set(suite, tryOuts(store, suite));
    const { checked, read, decided } = lastOf(events, about);
    const triedBy = [...(tried.get(suite)?.get(version) ?? [])];
    const state: TaskState = {
      task: task.slug,
      version,
      checks: [
        byCode("names", checked.names),
        byCode("exam", checked.exam),
        byCode("faults", checked.faults),
        byPerson(read, decided),
        triedBy.length === 0
          ? { check: "trial", state: "open", text: SAYS.trial.open }
          : {
              check: "trial",
              state: "passed",
              text: `tried out by ${triedBy.join(", ")}`,
            },
      ],
      triedBy,
    };
    if (read !== undefined) {
      const { examAsks, requestAsks, adapter, model } = read;
      state.gaps = { examAsks, requestAsks, adapter, model };
    }
    if (decided !== undefined) {
      const { accepted, reason, actor } = decided;
      state.decision = { accepted, reason };
      if (actor !== undefined) state.decision.actor = actor;
    }
    return state;
  });
}

const SHORT = {
  names: "names",
  exam: "exam",
  faults: "faults",
  request: "request",
  trial: "try-out",
} satisfies Record<TaskCheckName, string>;

/**
 * Why a comparison of these configurations leaves the task out; undefined when it takes it. A
 * configuration that is compared may not be the one that tried the task out.
 */
export function whyLeftOut(
  { checks, triedBy }: TaskState,
  compared: readonly string[],
): string | undefined {
  const missing = checks.find(({ state }) => state !== "passed");
  if (missing !== undefined) return `${SHORT[missing.check]}: ${missing.text}`;
  return triedBy.some((configuration) => !compared.includes(configuration))
    ? undefined
    : `${SHORT.trial}: only by ${triedBy.join(", ")}, which this run compares`;
}
