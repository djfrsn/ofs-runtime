/** Made-up answers of the server for the Metrics page, one for each state. Every name is made up. */
import type {
  NumbersGroupView,
  NumbersResponse,
  RangeKindView,
  SplitKindView,
} from "../../../../src/ui/server/api-types.ts";
import { madeUpId } from "../../data/made-up.ts";
import { LONG, UNBROKEN } from "../../kit/samples.ts";
import { RANGES, SPLITS } from "./choices.ts";
import { daysOf, needed, of } from "./needed-seed.ts";
import { numbersPath } from "./reads.ts";

/** The first factory of the made-up server, whose numbers every state shows. */
const FACTORY = { id: madeUpId("storefront", 0), name: "storefront" };

/** The clock of the made-up server (`shell/seed.ts`), and midnight of that day. */
export const NOW = new Date(2026, 0, 15, 10, 42);
export const day = (back: number) => new Date(2026, 0, 15 - back).toISOString();

/** How many days ago the first task ended. */
export const FIRST_DAY = 204;

export const DAYS = {
  today: 1,
  "7d": 7,
  "30d": 30,
  "90d": 90,
  all: 0,
} satisfies Record<RangeKindView, number>;

const count = (tasks: number, from = 0) => of(tasks, tasks, from);
const mean = (events: number, tasks: number, over: number) => ({
  count: of(events, tasks),
  mean: over === 0 ? null : Math.round((events / over) * 100) / 100,
});

/** The numbers of some tasks: how many ended in each way, and the rest in proportion. */
export function group(
  key: string,
  ended: { completed: number; failed: number; cancelled: number },
  other: Partial<NumbersGroupView> = {},
): NumbersGroupView {
  const { completed, failed, cancelled } = ended;
  const tasks = completed + failed + cancelled;
  const some = (share: number) => Math.round(completed * share);
  const none = completed === 0;
  return {
    key,
    tasks,
    completed: count(completed),
    failed: count(failed, completed),
    failedResolved: count(Math.floor(failed / 3), completed),
    cancelled: count(cancelled, completed + failed),
    clean: { share: of(null, 0), of: tasks },
    cost: {
      sum: of(none ? null : completed * 0.47, completed),
      median: of(none ? null : 0.41, completed),
      estimated: of(none ? null : completed * 0.05, some(0.2)),
      turnsEstimated: of(some(0.5), some(0.2)),
      tasksNotReported: count(some(0.08)),
      turnsNotReported: of(some(0.3), some(0.15)),
    },
    interventions: {
      gateAnswers: mean(Math.round(tasks * 1.27), completed, tasks),
      gateAnswersPerson: mean(Math.round(tasks * 0.46), some(0.4), tasks),
      gateAnswersNonInteractive: mean(
        Math.round(tasks * 0.81),
        some(0.7),
        tasks,
      ),
      kickbacks: mean(some(0.18), some(0.13), tasks),
      retries: mean(Math.ceil(failed / 2), Math.ceil(failed / 3), tasks),
      cancels: mean(cancelled, cancelled, tasks),
    },
    timeToCompletion: {
      median: of(none ? null : 860_000, completed),
      p90: of(none ? null : 6_720_000, completed),
    },
    rework: {
      stages: [
        { name: "implement", ...of(some(0.23), some(0.18)) },
        { name: "review", ...of(some(0.1), some(0.1)) },
        { name: "spec", ...of(some(0.03), some(0.03)) },
      ].filter(({ value }) => value !== 0),
      rejectedOutputs: of(some(0.13), some(0.1)),
      failedChecks: [
        { name: "tests", ...of(some(0.15), some(0.13)) },
        { name: "lint", ...of(some(0.08), some(0.08)) },
        { name: "typecheck", ...of(some(0.05), some(0.05)) },
      ].filter(({ value }) => value !== 0),
    },
    // Two in three with nobody stepping in, and a person needed on one in seven.
    ...needed(
      tasks,
      Math.round(tasks * 0.638),
      {
        retried: Math.round(tasks * 0.05),
        limit: Math.round(tasks * 0.043),
        merge: Math.round(tasks * 0.038),
        take: Math.round(tasks * 0.014),
        push: Math.round(tasks * 0.007),
      },
      {
        rework: Math.round(tasks * 0.05),
        cancelled,
        message: Math.round(tasks * 0.021),
      },
      Math.round(tasks * 0.152),
    ),
    ...other,
  };
}

const DENIALS: NumbersResponse["denials"] = [
  {
    name: "git push",
    ...of(4, 3),
    examples: [
      "git push origin HEAD:main",
      "git push --force-with-lease origin task/checkout-limits",
    ],
    reasons: [
      { reason: "pushing is the runtime’s job, not the agent’s", count: 4 },
    ],
  },
  {
    name: "curl",
    ...of(2, 2),
    examples: ["curl -fsS https://registry.example/packages/checkout"],
  },
  {
    name: "Write outside the workspace",
    ...of(1, 1),
    examples: ["Write ../shared/config.yaml"],
  },
];

const tasksOf = (tasks: number, from = 0) => ({
  count: tasks,
  tasks: of(tasks, tasks, from).tasks,
});

/** Reviews at high risk of 57 tasks: a few ran on the escalation, and two rules made most high. */
const HIGH_RISK: NonNullable<NumbersResponse["highRisk"]> = {
  reviews: { count: 74, tasks: tasksOf(57).tasks },
  escalated: tasksOf(12),
  escalationMissing: { count: 62, tasks: tasksOf(45, 12).tasks },
  rules: [
    { rule: 2, matched: ["payments/**", "**/package.json"], ...tasksOf(41) },
    { rule: 1, matched: ["400 or more changed lines"], ...tasksOf(18, 36) },
  ],
  noRule: tasksOf(3, 54),
};

const NO_HIGH_RISK: typeof HIGH_RISK = {
  reviews: tasksOf(0),
  escalated: tasksOf(0),
  escalationMissing: tasksOf(0),
  rules: [],
  noRule: tasksOf(0),
};

const DEFINITIONS = {
  range:
    "A task counts in a range by the time of its last terminal event: the event that set its final status of completed, failed or cancelled.",
  split:
    "The worker, model or adapter of the task's last stage turn; a task whose log records none is in the group “not recorded”.",
  completed:
    "Tasks whose last terminal event in the range set the status completed.",
  failed: "Tasks whose last terminal event in the range set the status failed.",
  cancelled:
    "Tasks whose last terminal event in the range set the status cancelled.",
  clean:
    "Of every task that ended in the range (completed, failed or cancelled), the share that completed with no kickback, no retry, no cancel and no answer to a gate the worker asked for mid-work: a failed or cancelled task counts against it.",
  ttcMedian:
    "The middle time from task.created to the completing event, over the completed tasks in the range.",
  ttcP90:
    "The time from task.created to the completing event at the 90th percentile by nearest rank.",
  gateAnswers:
    "gate.answered events of the tasks in the range; the mean is that count divided by the tasks in the range.",
  reworkStages:
    "Visits of each stage above one, summed over the tasks in the range: a stage a task entered three times adds 2.",
  failedChecks: "check.ran events with passed false, by check name.",
  denials:
    "permission.decided events with the decision denied, by the class of the request.",
  costSum:
    "The sum of usage.costUsd over every agent turn of the completed tasks in the range, judge turns included.",
};

const GROUPS = {
  none: [],
  worker: [
    group("implementer", { completed: 250, failed: 12, cancelled: 6 }),
    group("reviewer", { completed: 110, failed: 7, cancelled: 4 }),
    group("not recorded", { completed: 26, failed: 4, cancelled: 1 }),
  ],
  model: [
    group("large-2", { completed: 240, failed: 9, cancelled: 5 }),
    group("small-4", { completed: 120, failed: 10, cancelled: 5 }),
    group("not recorded", { completed: 26, failed: 4, cancelled: 1 }),
  ],
  adapter: [
    group("claude-code", { completed: 290, failed: 12, cancelled: 7 }),
    group("codex", { completed: 60, failed: 5, cancelled: 2 }),
    group("opencode", { completed: 10, failed: 2, cancelled: 1 }),
    group("not recorded", { completed: 26, failed: 4, cancelled: 1 }),
  ],
} satisfies Record<SplitKindView, readonly NumbersGroupView[]>;

/** The workers the numbers can be narrowed to. */
const WORKERS = ["implementer", "reviewer"];

/** The automations they can be narrowed to; the second has finished no task. */
const AUTOMATIONS = ["Dependency updates", "Nightly stock check"] as const;

/** What the days of a range add up to. */
export const inDays = (total: NumbersGroupView) => ({
  tasks: total.tasks,
  share: total.clean.share.value ?? 0,
  hands: total.hands?.count.value ?? 0,
});

/** What the server answers for a range and a split, with `other` in place of what it names. */
export function numbers(
  range: RangeKindView,
  split: SplitKindView,
  other: Partial<NumbersResponse> = {},
): NumbersResponse {
  const days = DAYS[range];
  const length = days === 0 ? FIRST_DAY + 1 : days;
  const total = group("", { completed: 386, failed: 23, cancelled: 11 });
  const before = group("", { completed: 300, failed: 40, cancelled: 20 });
  return {
    now: NOW.toISOString(),
    range: {
      kind: range,
      label: RANGES.find(({ value }) => value === range)?.label ?? range,
      from: days === 0 ? new Date(0).toISOString() : day(days - 1),
      to: NOW.toISOString(),
      ...(days === 0 && { allTime: true }),
    },
    finished: { first: day(FIRST_DAY), last: day(0) },
    split,
    factories: [FACTORY],
    factory: FACTORY.id,
    tasks: total.tasks,
    finishedEver: 1131,
    total,
    groups: [...GROUPS[split]],
    denials: DENIALS,
    highRisk: HIGH_RISK,
    days: daysOf(NOW, length, inDays(other.total ?? total)),
    definitions: DEFINITIONS,
    workers: WORKERS,
    automations: [...AUTOMATIONS],
    ...(days > 0 && {
      previous: {
        from: day(2 * days - 1),
        to: new Date(Date.parse(day(days - 1)) - 1).toISOString(),
        tasks: before.tasks,
        total: {
          ...before,
          timeToCompletion: {
            median: of(1_020_000, 300),
            p90: of(6_720_000, 300),
          },
        },
        denials: [{ name: "git push", ...of(6, 4), examples: [] }],
        days: daysOf(new Date(day(days)), days, inDays(before)),
      },
    }),
    ...other,
  };
}

/** The answers to every range and split a reader can choose in a state. */
export function answersOf(
  make: (range: RangeKindView, split: SplitKindView) => NumbersResponse,
): ReadonlyMap<string, object> {
  const all = new Map<string, object>();
  for (const { value: range } of RANGES)
    for (const { value: split } of SPLITS)
      all.set(
        numbersPath(FACTORY.id, { range, split, automation: "", worker: "" }),
        make(range, split),
      );
  return all;
}

/** The numbers of one worker's tasks: its group of the split by worker, as the whole. */
function ofWorker(range: RangeKindView, split: SplitKindView, worker: string) {
  const one = GROUPS.worker.find(({ key }) => key === worker);
  const total: NumbersGroupView = {
    ...(one ?? group(worker, { completed: 0, failed: 0, cancelled: 0 })),
    key: "",
  };
  return numbers(range, split, {
    worker,
    tasks: total.tasks,
    total,
    groups: split === "none" ? [] : [{ ...total, key: worker }],
    denials: DENIALS.slice(0, 1),
  });
}

/** The numbers of one automation's tasks, all of them made by one worker; of the second none. */
function ofAutomation(
  range: RangeKindView,
  split: SplitKindView,
  automation: (typeof AUTOMATIONS)[number],
) {
  const some = automation === AUTOMATIONS[0];
  const total = group("", {
    completed: some ? 40 : 0,
    failed: 0,
    cancelled: 0,
  });
  const answer = numbers(range, split, {
    automation,
    tasks: total.tasks,
    finishedEver: total.tasks,
    total,
    groups: split === "none" || !some ? [] : [{ ...total, key: "implementer" }],
    denials: [],
  });
  if (some) return answer;
  const { finished: _, previous: __, ...none } = answer;
  return none;
}

/** Every range and split, of every task and of each worker's and each automation's alone. */
export const READY: ReadonlyMap<string, object> = new Map([
  ...answersOf((range, split) => numbers(range, split)),
  ...RANGES.flatMap(({ value: range }) =>
    SPLITS.flatMap(({ value: split }) => [
      ...WORKERS.map(
        (worker) =>
          [
            numbersPath(FACTORY.id, { range, split, automation: "", worker }),
            ofWorker(range, split, worker),
          ] as const,
      ),
      ...AUTOMATIONS.map(
        (automation) =>
          [
            numbersPath(FACTORY.id, { range, split, automation, worker: "" }),
            ofAutomation(range, split, automation),
          ] as const,
      ),
    ]),
  ),
]);

const nothing = group("", { completed: 0, failed: 0, cancelled: 0 });
const empty = { tasks: 0, total: nothing, groups: [], denials: [], days: [] };

/** Nothing finished today, and the last 7 days have something. */
export const NONE_TODAY = answersOf((range, split) =>
  range === "today"
    ? numbers(range, split, {
        ...empty,
        wider: { kind: "7d", label: "7 days", tasks: 9 },
      })
    : numbers(range, split),
);

/** Nothing finished in any range, though tasks have finished once: no wider range has any. */
export const NONE_IN_RANGE = answersOf((range, split) =>
  numbers(range, split, empty),
);

export const NONE_EVER = answersOf((range, split) => {
  const {
    finished: _,
    previous: __,
    ...rest
  } = numbers(range, split, {
    ...empty,
    finishedEver: 0,
  });
  return rest;
});

export const UNREADABLE = answersOf((range, split) =>
  numbers(range, split, {
    ...empty,
    finishedEver: 0,
    unreadable: {
      kind: "schema",
      message:
        "its state was written by a newer version of the runtime (schema 9, this one reads up to 8); update the runtime to read it",
    },
  }),
);

/** One task finished, and nothing in the period before: no number can be compared. */
export const ONE_TASK = answersOf((range, split) => {
  const total = group("", { completed: 1, failed: 0, cancelled: 0 });
  return numbers(range, split, {
    tasks: 1,
    total,
    groups: split === "none" ? [] : [{ ...total, key: "implementer" }],
    denials: [],
    highRisk: NO_HIGH_RISK,
    ...(DAYS[range] > 0 && {
      previous: {
        from: day(2 * DAYS[range] - 1),
        to: day(DAYS[range]),
        tasks: 0,
        total: nothing,
        denials: [],
      },
    }),
  });
});

export const LONG_NAMES = answersOf((range, split) => {
  const base = numbers(range, split);
  const long = { name: UNBROKEN, ...of(12_345, 1204) };
  return {
    ...base,
    total: {
      ...base.total,
      // A large number, with few made-up tasks behind it: the list is built when the page loads.
      completed: of(1_234_567, 1204),
      timeToCompletion: {
        median: of(987_654_321, 39),
        p90: of(9_876_543_210, 39),
      },
      rework: {
        ...base.total.rework,
        stages: [long, ...base.total.rework.stages],
        failedChecks: [{ name: LONG, ...of(7, 7) }],
      },
    },
    groups: base.groups.map((one, at) =>
      at === 0 ? { ...one, key: UNBROKEN } : one,
    ),
    denials: [
      { ...long, name: LONG, examples: [UNBROKEN, LONG] },
      ...base.denials,
    ],
    highRisk: {
      ...HIGH_RISK,
      rules: [{ rule: 1, matched: [UNBROKEN, LONG], ...tasksOf(57) }],
    },
  };
});

/** An older server: no period before, no worker or automation to narrow to, no days, and nothing a person did. */
export const FIELDS_ABSENT = answersOf((range, split) => {
  const {
    previous: _,
    finished: __,
    workers: ___,
    automations: _automations,
    days: ____,
    highRisk: _highRisk,
    total,
    ...rest
  } = numbers(range, split);
  const {
    hands: _hands,
    handKinds: _handKinds,
    changesOfMind: _minds,
    mindKinds: _mindKinds,
    workBetweenInterrupts: _between,
    ...known
  } = total;
  return { ...rest, total: known, definitions: {} };
});
