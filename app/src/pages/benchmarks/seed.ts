/** Made-up answers of the server for the Benchmarks page, one for each state. Every name is made up. */
import type { BenchEstimateResponse } from "../../../../src/ui/server/api/bench-estimate-types.ts";
import type {
  BenchCellView,
  BenchConfigurationView,
  BenchRunRowView,
  BenchRunView,
  BenchSuiteView,
  BenchTrialView,
  MeasureResponse,
} from "../../../../src/ui/server/api-types.ts";
import { madeUpId, minutesAgo } from "../../data/made-up.ts";
import { UNBROKEN } from "../../kit/samples.ts";

/** The factory the made-up server opens a page of. */
export const SHOP = { id: madeUpId("storefront", 0), name: "storefront" };
const DOCS = { id: madeUpId("docs-site", 1), name: "docs-site" };

const DAY = 24 * 60;

const TASKS = [
  { slug: "push-opt-in", title: "Ask for push notifications once" },
  { slug: "scroll-restore", title: "Keep the scroll position on back" },
  { slug: "export", title: "Export the order list as a file" },
  { slug: "palette", title: "Match tags in the command list" },
];

/** For each configuration: the trials of each task that passed, of three; and what a trial cost. */
const PLAN: readonly {
  name: string;
  /** What it runs in place of the worker's own. */
  harness?: string;
  model: string;
  passed: readonly number[];
  cost: number | null;
  ms: number;
}[] = [
  {
    name: "high-quality",
    model: "model-large",
    passed: [3, 3, 3, 2],
    cost: 0.31,
    ms: 412_000,
  },
  {
    name: "balanced",
    harness: "claude-code",
    model: "model-medium",
    passed: [2, 2, 3, 2],
    cost: 0.2,
    ms: 265_000,
  },
  {
    name: "fast",
    harness: "opencode",
    model: "model-small",
    passed: [1, 1, 2, 0],
    cost: 0.12,
    ms: 148_000,
  },
];

const TRIALS_PER_TASK = 3;

const trial = (
  at: number,
  passed: boolean,
  cost: number | null,
  ms: number,
): BenchTrialView => ({
  trial: at + 1,
  outcome: passed ? "pass" : "fail",
  ran: true,
  durationMs: ms + at * 7000,
  costUsd: cost,
  // The judge is harder to please than the checks on the last trial of a cell.
  judge: passed && at < 2 ? "pass, unvalidated" : "fail, unvalidated",
  judgePassed: passed && at < 2,
  ...(!passed && { reason: "the check unit-tests failed" }),
  // The last trial of a cell that failed ran into the time limit of its check.
  ...(!passed && at === 2 && { timedOut: true }),
});

const cellsOf = (plan: typeof PLAN): BenchCellView[] =>
  plan.flatMap(({ name, passed, cost, ms }) =>
    TASKS.map(({ slug }, task) => ({
      configuration: name,
      task: slug,
      trials: Array.from({ length: TRIALS_PER_TASK }, (_, at) =>
        trial(at, at < (passed[task] ?? 0), cost, ms),
      ),
    })),
  );

/** One override in the words of the server. */
const overridesText = (harness: string | undefined, model: string) =>
  `implementer: ${harness === undefined ? "" : `${harness} `}${model}`;

const configurationsOf = (plan: typeof PLAN): BenchConfigurationView[] =>
  plan.map(({ name, harness, model, passed, cost, ms }) => {
    const trials = TASKS.length * TRIALS_PER_TASK;
    const pass = passed.reduce((sum, one) => sum + one, 0);
    return {
      name,
      overrides: overridesText(harness, model),
      trials,
      ran: trials,
      pass,
      fail: trials - pass,
      codePassRate: pass / trials,
      costUsd: cost === null ? null : cost * trials,
      costReported: cost === null ? 0 : trials,
      meanDurationMs: ms + 7000,
    };
  });

const runOf = (
  runId: string,
  plan: typeof PLAN,
  other: Partial<BenchRunView> = {},
): BenchRunView => {
  const configurations = configurationsOf(plan);
  return {
    factory: SHOP,
    runId,
    suite: { slug: "checkout", name: "Checkout changes" },
    target: "worker implementer",
    startedAt: minutesAgo(4 * DAY + 41),
    endedAt: minutesAgo(4 * DAY),
    trialsPerTask: TRIALS_PER_TASK,
    judgeModel: "judge-large",
    configurations,
    tasks: TASKS,
    cells: cellsOf(plan),
    judge: { verdicts: 36, costUsd: 0.42, costReported: 36 },
    chart: {
      points: configurations.flatMap((one) =>
        one.costUsd === null || one.codePassRate === null
          ? []
          : [
              {
                configuration: one.name,
                costUsd: one.costUsd,
                passRate: one.codePassRate,
                ran: one.ran,
              },
            ],
      ),
      omitted: configurations
        .filter((one) => one.costUsd === null)
        .map((one) => ({
          configuration: one.name,
          reason: "no trial reported a cost",
        })),
    },
    ...other,
  };
};

const rowOf = (
  run: BenchRunView,
  other: Partial<BenchRunRowView> = {},
): BenchRunRowView => ({
  factory: run.factory,
  runId: run.runId,
  suite: run.suite.name,
  suiteSlug: run.suite.slug,
  configurations: run.configurations.length,
  tasks: run.tasks.length,
  trials: run.cells.reduce((sum, cell) => sum + cell.trials.length, 0),
  costUsd: run.configurations.some((one) => one.costUsd !== null)
    ? run.configurations.reduce((sum, one) => sum + (one.costUsd ?? 0), 0)
    : null,
  ...(run.startedAt !== undefined && { startedAt: run.startedAt }),
  ...(run.endedAt !== undefined && { endedAt: run.endedAt }),
  ...other,
});

const SUITE: BenchSuiteView = {
  slug: "checkout",
  name: "Checkout changes",
  description:
    "Four changes to the checkout, each started from the commit before the change was made.",
  target: "worker implementer",
  judgeModel: "judge-large",
  configurations: PLAN.map(({ name, harness, model }) => ({
    name,
    overrides: overridesText(harness, model),
    parts: [
      {
        worker: "implementer",
        model,
        ...(harness !== undefined && { harness }),
      },
    ],
  })),
  tasks: TASKS.map((task, at) => ({
    ...task,
    checks: 1 + (at % 2),
    refs: [
      {
        repository: "example-org/storefront",
        commit: `${(at + 3).toString(16)}f2a9c1d07ab35e6618c0f4d2b7a9e3c5a1b2c3d`,
      },
    ],
  })),
  command: "ofs bench checkout",
};

/** A suite with one configuration it does not declare, and a task that starts from nothing. */
const SMOKE: BenchSuiteView = {
  slug: "smoke",
  name: "Smoke",
  target: "the whole task (scopeMode: task)",
  configurations: [{ name: "default", overrides: "factory as declared" }],
  tasks: [{ slug: "hello", title: "Write a hello page", checks: 1, refs: [] }],
  command: "ofs bench smoke",
};

export const RUN = runOf("b-k3m9qa", PLAN);

/** The same suite a week before: one configuration reported no cost, and one did not run. */
const NO_COST_PLAN = PLAN.map((one, at) =>
  at === 2 ? { ...one, cost: null } : one,
);
const earlier = runOf("b-p7wd2c", NO_COST_PLAN, {
  startedAt: minutesAgo(11 * DAY + 38),
  endedAt: minutesAgo(11 * DAY),
  judge: { verdicts: 24, costUsd: null, costReported: 0 },
});
const [careful, balanced, fast] = earlier.configurations;
const RUN_WITH_GAPS: BenchRunView = {
  ...earlier,
  configurations: [
    ...(careful ? [careful] : []),
    ...(balanced
      ? [
          {
            ...balanced,
            ran: 0,
            pass: 0,
            fail: 0,
            codePassRate: null,
            costUsd: null,
            costReported: 0,
            meanDurationMs: null,
            notRunReason: `the adapter reported an error on every turn: <script>alert(1)</script>`,
          },
        ]
      : []),
    ...(fast ? [fast] : []),
  ],
  cells: earlier.cells.map((cell) =>
    cell.configuration === "balanced"
      ? {
          ...cell,
          trials: cell.trials.map((one) => ({
            trial: one.trial,
            outcome: "error",
            ran: false,
            reason: "the adapter reported an error on every turn",
            durationMs: null,
            costUsd: null,
          })),
        }
      : cell,
  ),
  chart: {
    points: earlier.chart.points.filter(
      ({ configuration }) => configuration === "high-quality",
    ),
    omitted: [
      { configuration: "balanced", reason: "no trial of it ran" },
      { configuration: "fast", reason: "no trial reported a cost" },
    ],
  },
};

const BROKEN: BenchRunRowView = {
  factory: SHOP,
  runId: "b-x4hn8s",
  suite: "—",
  configurations: 0,
  tasks: 0,
  trials: 0,
  problem:
    "the report file of this run cannot be read: Unexpected end of JSON input",
};

/** Runs that have no report to read, and are not failed for it: one of each state a queued run has. */
const UNFINISHED: BenchRunRowView[] = [
  { state: "queued" as const, runId: "b-q7queue", ran: false },
  { state: "running" as const, runId: "b-r5going", ran: true },
  { state: "cancelling" as const, runId: "b-c2ending", ran: true },
  {
    state: "cancelled" as const,
    runId: "b-c9ended",
    ran: true,
    endedAt: minutesAgo(9),
  },
].map(({ ran, ...run }) => ({
  factory: SHOP,
  suite: "Checkout changes",
  suiteSlug: "checkout",
  configurations: 3,
  tasks: 20,
  trials: 180,
  costUsd: ran ? 1.86 : null,
  ...(ran && { startedAt: minutesAgo(50) }),
  ...run,
}));

/** A run of another factory: the page of this one does not list it. */
const ELSEWHERE = rowOf(runOf("b-elsewhere", PLAN, { factory: DOCS }));

const ROWS = [rowOf(RUN), rowOf(RUN_WITH_GAPS), BROKEN, ELSEWHERE];

const answer = (other: Partial<MeasureResponse> = {}): MeasureResponse => ({
  now: minutesAgo(0),
  factories: [SHOP, DOCS],
  scorers: [],
  runs: ROWS,
  suites: [SUITE, SMOKE],
  ...other,
});

export const LIST = answer();
export const NO_RUN = answer({ runs: [ELSEWHERE] });
export const NO_SUITE = answer({ runs: [ELSEWHERE], suites: [] });
export const ONE_RUN = answer({ run: RUN });
export const ONE_WITH_GAPS = answer({ run: RUN_WITH_GAPS });
export const ONE_BROKEN = answer({
  runProblem: {
    runId: BROKEN.runId,
    message: BROKEN.problem ?? "",
  },
});

export const QUEUED_RUNS = answer({ runs: [...UNFINISHED, ...ROWS] });
export const ONE_RUNNING = answer({
  runs: [...UNFINISHED, ...ROWS],
  runProblem: {
    runId: "b-r5going",
    message: "this run is running: its report is written when it ends",
  },
});

/** A run of another factory that is asked for here: the server gives it, the page does not show it. */
export const ONE_OF_ANOTHER_FACTORY = answer({
  run: runOf("b-elsewhere", PLAN, { factory: DOCS }),
});

/** Sixty runs: three pages of the list. */
export const MANY = answer({
  runs: Array.from({ length: 60 }, (_, at) =>
    rowOf(RUN, {
      runId: `b-run${String(at + 1).padStart(3, "0")}`,
      startedAt: minutesAgo((at + 1) * DAY),
      endedAt: minutesAgo((at + 1) * DAY - 40),
    }),
  ),
});

const LONG_PLAN: typeof PLAN = PLAN.map((one, at) =>
  at === 0
    ? { ...one, name: `configuration-${UNBROKEN}`, model: UNBROKEN }
    : one,
);
const LONG_RUN = runOf("b-longnames", LONG_PLAN, {
  suite: { slug: `suite-${UNBROKEN}`, name: `Suite ${UNBROKEN}` },
  target: `worker ${UNBROKEN}`,
  judgeModel: UNBROKEN,
});
export const LONG_NAMES = answer({
  runs: [rowOf(LONG_RUN), ...ROWS],
  suites: [
    {
      ...SUITE,
      slug: `suite-${UNBROKEN}`,
      name: `Suite ${UNBROKEN}`,
      description: UNBROKEN,
    },
  ],
  run: LONG_RUN,
});

/** Seven configurations: more than a scatter draws. */
const SEVEN_PLAN = Array.from({ length: 7 }, (_, at) => ({
  name: `config-${at + 1}`,
  model: `model-${at + 1}`,
  passed: [3 - (at % 4), 2, (at * 2) % 4, at % 3],
  cost: 0.05 + at * 0.04,
  ms: 100_000 + at * 30_000,
}));
export const SEVEN = answer({ run: runOf("b-seven", SEVEN_PLAN) });

/** A server of a version that says neither the suites nor when a run ended and what it cost. */
const bareRow = ({
  endedAt: _,
  costUsd: __,
  suiteSlug: ___,
  ...row
}: BenchRunRowView) => row;
export const FIELDS_ABSENT: MeasureResponse = {
  now: minutesAgo(0),
  factories: [SHOP, DOCS],
  scorers: [],
  runs: ROWS.map(bareRow),
};

/** What earlier trials of the first suite took: every task under every configuration, at the plan's cost. */
export const EARLIER: BenchEstimateResponse = {
  factory: SHOP,
  suite: SUITE.slug,
  runs: 2,
  cells: PLAN.flatMap(({ name, cost, ms }) =>
    TASKS.map(({ slug }) => ({
      configuration: name,
      task: slug,
      trials: 6,
      durationMs: ms,
      costReported: cost === null ? 0 : 6,
      costUsd: cost,
    })),
  ),
};

/** Earlier trials of one configuration only, and without a cost. */
export const EARLIER_PARTLY: BenchEstimateResponse = {
  ...EARLIER,
  runs: 1,
  cells: EARLIER.cells
    .filter(({ configuration }) => configuration === PLAN[0]?.name)
    .map((cell, at) => (at === 0 ? cell : { ...cell, costUsd: null })),
};

export const EARLIER_NONE: BenchEstimateResponse = {
  ...EARLIER,
  runs: 0,
  cells: [],
};

/** The slug of the suite the plans are of. */
export const PLANNED = SUITE.slug;
