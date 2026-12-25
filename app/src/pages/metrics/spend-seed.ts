/**
 * Made-up answers of the server for the Spend and the Efficiency tabs, one for each state. Every
 * name is made up, and the sums agree with each other: the weeks and the models add up to the
 * spend of the range.
 */
import type { CostSum } from "../../../../src/numbers/cost.ts";
import type { SpendResponse } from "../../../../src/ui/server/api/spend-types.ts";
import { madeUpId } from "../../data/made-up.ts";
import { LONG, UNBROKEN } from "../../kit/samples.ts";
import { RANGES } from "./choices.ts";
import { spendPath } from "./spend-reads.ts";

const FACTORY = madeUpId("storefront", 0);
const WORKERS = ["implementer", "reviewer", "reporter"];
const AUTOMATIONS = ["Dependency updates", "Nightly stock check"];

/** The clock of the made-up server (`shell/seed.ts`), and the Monday of that week. */
const NOW = new Date(2026, 0, 15, 10, 42);
const monday = (weeksBack: number) =>
  new Date(Date.UTC(2026, 0, 12 - 7 * weeksBack)).toISOString().slice(0, 10);
const day = (back: number) => new Date(2026, 0, 15 - back).toISOString();

type Range = (typeof RANGES)[number]["value"];
const DAYS = { today: 1, "7d": 7, "30d": 30, "90d": 90, all: 117 } as const;

const cents = (usd: number) => Math.round(usd * 100) / 100;

/** A sum whose every turn reported its cost. */
const reported = (usd: number | null, turns: number): CostSum => ({
  usd: usd === null ? null : cents(usd),
  reported: usd === null ? 0 : turns,
  estimatedUsd: null,
  estimated: 0,
  notReported: 0,
  inputTokens: usd === null ? null : Math.round(usd * 1_190_000),
  outputTokens: usd === null ? null : Math.round(usd * 23_000),
});

/** The same with turns whose cost was estimated and turns that reported none. */
const partly = (
  usd: number | null,
  turns: number,
  estimatedUsd: number | null,
  estimated: number,
  notReported: number,
): CostSum => ({
  ...reported(usd, turns),
  estimatedUsd,
  estimated,
  notReported,
});

const NO_COST = reported(null, 0);

/** The stages of the made-up factory, with the share of the agents' time each took. */
const STAGES: readonly (readonly [stage: string, share: number])[] = [
  ["implement", 0.7],
  ["review", 0.2],
  ["plan", 0.1],
];

/** The time of the range's turns, some of which may have recorded none, and that by stage. */
function agentTime(turns: number, days: number, notRecorded: number) {
  const byStage = STAGES.map(([stage, share], at) => {
    const silent = at === 0 ? notRecorded : 0;
    const of = Math.round(turns * share);
    const ms = (of - silent) * 540_000;
    return { stage, ms, toolMs: ms / 4, turns: of, notRecorded: silent };
  });
  const sum = (key: "ms" | "toolMs" | "turns" | "notRecorded") =>
    byStage.reduce((all, stage) => all + stage[key], 0);
  return {
    ms: sum("ms"),
    toolMs: sum("toolMs"),
    turns: sum("turns"),
    notRecorded: sum("notRecorded"),
    days,
    byStage,
  };
}

const NO_TIME = {
  ms: null,
  toolMs: null,
  turns: 0,
  notRecorded: 0,
  days: 0,
  byStage: [],
};

const ids = (count: number, from = 0) =>
  Array.from(
    { length: count },
    (_, at) => `t-${String(from + at + 1).padStart(3, "0")}`,
  );

const tasksCost = (count: number, each: number | null, whole: boolean) => ({
  tasks: ids(count),
  cost:
    each === null
      ? NO_COST
      : whole
        ? reported(each * count, count * 7)
        : partly(each * count, count * 7, cents(count * 0.03), count, 6),
  each,
});

/** What the turns of each of the last thirteen weeks reported, and what a merge cost in it. */
const WEEKS: readonly (readonly [
  spend: number,
  merges: number,
  each: number,
])[] = [
  [47.0, 8, 5.04],
  [35.1, 7, 5.12],
  [40.0, 9, 5.47],
  [37.3, 8, 5.44],
  [39.7, 9, 5.62],
  [34.0, 7, 5.0],
  [35.2, 8, 5.05],
  [43.6, 9, 5.1],
  [34.2, 9, 4.26],
  [41.7, 8, 5.29],
  [39.4, 8, 4.87],
  [37.6, 7, 3.77],
  [40.1, 7, 4.67],
];

/** How many of the last weeks a range reaches into. */
const WEEKS_IN = { today: 1, "7d": 2, "30d": 5, "90d": 13, all: 13 } as const;

const MODELS: readonly (readonly [model: string, share: number])[] = [
  ["claude-opus-5-5", 0.713],
  ["claude-sonnet-5-5", 0.259],
  ["claude-haiku-5-5", 0.028],
];

const EXPENSIVE = [
  ["Keep the cart when a session expires", "X-cart-session", 418, 18.4, true],
  [
    "Batch the price updates of a large catalogue",
    "X-price-batch",
    402,
    14.75,
    true,
  ],
  ["Invoices: keep the tax lines in the PDF", undefined, 433, 11.2, false],
  ["Search: match product names loosely", "X-search", undefined, 9.85, false],
  ["Order history on the account page", undefined, 427, 8.3, true],
] as const;

interface Made {
  /** Every turn reported its cost: nothing is a lower bound. */
  readonly whole?: boolean;
  /** The factory records no merge: it has no landing stage. */
  readonly noMerge?: boolean;
  readonly worker?: string;
  readonly automation?: string;
}

function period(range: Range, made: Made, scale = 1) {
  const whole = made.whole === true;
  const weeks = WEEKS.slice(-WEEKS_IN[range]);
  const usd = cents(weeks.reduce((sum, [week]) => sum + week, 0) * scale);
  const merges = made.noMerge
    ? 0
    : Math.round(weeks.reduce((sum, [, count]) => sum + count, 0) * scale);
  const mergedCost = cents(
    weeks.reduce((sum, [, count, each]) => sum + count * each, 0) * scale,
  );
  // The period before cost a little more for each merge and for each task.
  const dearer = scale === 1 ? 1 : 1.124;
  const each = merges === 0 ? null : cents((mergedCost / merges) * dearer);
  const all = whole
    ? reported(usd, weeks.length * 62)
    : partly(usd, weeks.length * 62, cents(1.48 * weeks.length), 68, 34);
  return {
    spend: all,
    scorers: {
      cost: whole
        ? reported(usd * 0.042, 84)
        : partly(usd * 0.042, 84, null, 0, 2),
      tasks: ids(Math.round(6.5 * weeks.length)),
    },
    days: DAYS[range],
    dailyUsd: cents(usd / DAYS[range]),
    completed: tasksCost(
      Math.round(merges * 1.2) + 3,
      cents(4.21 * dearer),
      whole,
    ),
    merged: {
      ...tasksCost(merges, each, whole),
      perThousand: each === null ? null : cents(1000 / each),
      agentMs: merges === 0 ? null : merges * 5_040_000,
      agentMsEach: merges === 0 ? null : 5_040_000,
    },
  };
}

function spend(range: Range, made: Made = {}): SpendResponse {
  const whole = made.whole === true;
  const now = period(range, made);
  const merges = now.merged.tasks.length;
  const weeks = WEEKS.slice(-WEEKS_IN[range]);
  const usd = now.spend.usd ?? 0;
  const response: SpendResponse = {
    ...now,
    now: NOW.toISOString(),
    range: {
      kind: range,
      label: RANGES.find(({ value }) => value === range)?.label ?? "",
      from: range === "all" ? new Date(0).toISOString() : day(DAYS[range] - 1),
      to: NOW.toISOString(),
      ...(range === "all" && { allTime: true }),
    },
    factory: FACTORY,
    workers: WORKERS,
    automations: AUTOMATIONS,
    agentTime: agentTime(
      weeks.length * 62,
      // Nobody worked at the weekends of the made-up weeks.
      Math.ceil((DAYS[range] * 5) / 7),
      whole ? 0 : 12,
    ),
    weeks: weeks.map(([weekSpend, count, each], at) => {
      const merged = made.noMerge ? 0 : count;
      return {
        from: monday(weeks.length - 1 - at),
        spend: whole
          ? reported(weekSpend, 62)
          : partly(weekSpend, 62, 1.48, 5, 3),
        merged: tasksCost(merged, merged === 0 ? null : each, whole),
        current: at === weeks.length - 1,
      };
    }),
    byModel: [
      ...MODELS.map(([model, share]) => ({
        model,
        cost: reported(usd * share, 200),
      })),
      ...(whole
        ? []
        : [
            {
              model: "gpt-6.2-sol",
              cost: partly(null, 0, now.spend.estimatedUsd, 68, 0),
            },
            { model: "gpt-5.6-luna", cost: partly(null, 0, null, 0, 34) },
          ]),
    ],
    rework: {
      rounds: Math.round(4.7 * weeks.length),
      tasks: ids(Math.round(3.1 * weeks.length)),
      cost: whole
        ? reported(usd * 0.19, 61)
        : partly(usd * 0.19, 61, 2.4, 9, 4),
    },
    byAutomation:
      merges === 0
        ? []
        : [
            { automation: null, merged: tasksCost(31, 5.8, whole) },
            {
              automation: "Dependency updates",
              merged: tasksCost(40, 4.55, true),
            },
            {
              automation: "Nightly stock check",
              merged: tasksCost(Math.max(1, merges - 71), 3.9, true),
            },
          ],
    byWorker:
      merges === 0
        ? []
        : [
            ["implementer", 384, 3.58],
            ["reviewer", 140, 0.86],
            ["reporter", 420, 0.42],
          ].map(([worker, tasks, each]) => ({
            worker: String(worker),
            tasks: ids(Number(tasks)),
            cost: reported(Number(each) * merges, 300),
            each: Number(each),
          })),
    expensive: EXPENSIVE.map(([title, ticket, number, cost, merged], at) => ({
      taskId: `t-${String(at + 1).padStart(3, "0")}`,
      title,
      ...(ticket !== undefined && { ticket }),
      status: "completed",
      ...(number !== undefined && {
        pullRequest: {
          number,
          url: `https://github.com/example-org/storefront/pull/${number}`,
        },
      }),
      merged: merged && !made.noMerge,
      model: at < 3 ? "claude-opus-5-5" : "claude-sonnet-5-5",
      models: 3 - (at % 3),
      cost: whole || at > 1 ? reported(cost, 40) : partly(cost, 40, 0.42, 3, 1),
    })),
    definitions: DEFINITIONS,
  };
  if (range !== "all") response.previous = period(range, made, 1.12);
  if (made.worker !== undefined) response.worker = made.worker;
  if (made.automation !== undefined) {
    response.automation = made.automation;
    response.byAutomation = response.byAutomation.filter(
      ({ automation }) => automation === made.automation,
    );
  }
  return response;
}

/** The words of the server, shortened: the page shows whatever the server sends. */
const DEFINITIONS = {
  spend:
    "The sum of usage.costUsd over every agent turn that returned in the range.",
  dailyAverage: "The spend of the range divided by its calendar days.",
  scorerSpend: "The part of the spend that judge turns reported.",
  mergedCost:
    "The cost every agent turn of the merged tasks reported, divided by the number of merged tasks.",
  merged:
    "A completed task counts as a merged pull request when a stage's accepted output said result: merged.",
  mergedPerThousand: "1,000 divided by the cost for each merged pull request.",
  agentHours:
    "The time of every agent turn of the merged tasks, divided by the number of merged tasks.",
  agentTime:
    "The time of every agent turn that returned in the range, judge turns included. It is the agents' time, not a person's.",
  completedCost:
    "The cost every agent turn of a completed task reported, for each completed task.",
};

/** The answers to every range in a state: of every task, each worker's and each automation's. */
function answersOf(
  make: (range: Range, narrowed: Made) => SpendResponse,
): ReadonlyMap<string, object> {
  const all = new Map<string, object>();
  for (const { value: range } of RANGES)
    for (const narrowed of [
      {},
      ...WORKERS.map((worker) => ({ worker })),
      ...AUTOMATIONS.map((automation) => ({ automation })),
    ])
      all.set(
        spendPath(FACTORY, { range, automation: "", worker: "", ...narrowed }),
        make(range, narrowed),
      );
  return all;
}

export const SPEND_READY = answersOf(spend);

/** Every turn reported its cost: no number is a lower bound, and nothing is left out. */
export const SPEND_WHOLE = answersOf((range) => spend(range, { whole: true }));

/** A factory with no landing stage: tasks complete, and no merge is recorded. */
export const SPEND_NO_MERGE = answersOf((range) =>
  spend(range, { noMerge: true }),
);

const nothing = (range: Range): SpendResponse => {
  const base = spend(range, { noMerge: true });
  const none = { tasks: [], cost: NO_COST, each: null };
  const blank = {
    spend: NO_COST,
    scorers: { cost: NO_COST, tasks: [] },
    days: DAYS[range],
    dailyUsd: null,
    completed: none,
    merged: { ...none, perThousand: null, agentMs: null, agentMsEach: null },
  };
  return {
    ...base,
    ...blank,
    ...(base.previous !== undefined && { previous: blank }),
    agentTime: NO_TIME,
    weeks: base.weeks.map((week) => ({ ...week, spend: NO_COST })),
    byModel: [],
    rework: { rounds: 0, tasks: [], cost: NO_COST },
    expensive: [],
  };
};

/** No turn returned and no task finished in the range. */
export const SPEND_NOTHING = answersOf(nothing);

export const SPEND_UNREADABLE = answersOf((range) => ({
  ...nothing(range),
  unreadable: {
    kind: "schema",
    message:
      "its state was written by a newer version of the runtime (schema 9, this one reads up to 8); update the runtime to read it",
  },
}));

export const SPEND_LONG = answersOf((range) => {
  const base = spend(range);
  const big = partly(1_234_567.89, 98_765, 54_321.09, 4321, 8765);
  return {
    ...base,
    spend: big,
    dailyUsd: 13_717.42,
    merged: { ...base.merged, each: 98_765.43, perThousand: 0.01, cost: big },
    byModel: [{ model: UNBROKEN, cost: big }, ...base.byModel],
    byAutomation: [
      { automation: LONG, merged: { ...tasksCost(3, 98_765.43, false) } },
      ...base.byAutomation,
    ],
    byWorker: [
      {
        worker: UNBROKEN,
        tasks: ids(1204),
        cost: big,
        each: 98_765.43,
      },
      ...base.byWorker,
    ],
    expensive: base.expensive.map((row, at) =>
      at === 0
        ? {
            ...row,
            title: LONG,
            ticket: "X-a-very-long-ticket-key-of-a-task",
            model: UNBROKEN,
            cost: big,
            pullRequest: { number: 1_234_567 },
          }
        : row,
    ),
  };
});

/** Turns from before the agent's model was recorded: they name an alias, which says no version. */
export const SPEND_ALIAS = answersOf((range) => {
  const base = spend(range);
  return {
    ...base,
    byModel: [
      { model: "opus", cost: partly(212.4, 128, null, 0, 3) },
      ...base.byModel,
      { model: "sonnet", cost: partly(null, 0, null, 0, 2) },
    ],
  };
});
