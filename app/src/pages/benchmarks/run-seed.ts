/**
 * Made-up answers of the server for a benchmark run that is planned, goes on or was cancelled:
 * the types are the server's own. Every name is made up.
 */
import { type Session, SESSION_PATH } from "../../../../src/app/act.ts";
import type { BenchActed } from "../../../../src/app/act-bench.ts";
import type { TaskState } from "../../../../src/measure/task-state-types.ts";
import type {
  BenchRunResponse,
  BenchRunTrialView,
} from "../../../../src/ui/server/api/bench-run-types.ts";
import type { BenchSourceResponse } from "../../../../src/ui/server/api/bench-source-types.ts";
import type {
  BenchRunRowView,
  BenchSuiteView,
} from "../../../../src/ui/server/api-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import type { MadeUpAct } from "../bench.ts";
import { benchRunPath } from "./bench-reads.ts";
import { answer, SHOP, SUITE } from "./seed.ts";
import { TASKS } from "./verdict-seed.ts";

export const PERSON: Session = {
  acts: { kind: "person", name: "sam" },
  token: "made-up",
};
export const DELEGATE: Session = {
  acts: { kind: "delegate", name: "foreman-bot" },
  token: "made-up",
};

export const SOURCE: BenchSourceResponse = {
  factory: SHOP.id,
  present: {
    branch: "main",
    commit: "b0b4634d2e8f1a5c7093e6b4d8a2f0c1e5b7d9a3",
  },
  branches: [
    { name: "main", commit: "b0b4634d2e8f1a5c7093e6b4d8a2f0c1e5b7d9a3" },
    {
      name: "shorter-review",
      commit: "5e9d1c07ab35e6618c0f4d2b7a9e3c5a1b2c3d4e",
    },
  ],
  more: 0,
};

/** How a task stands that passed its five checks; `faults` is why another did not. */
const standing = (task: string, faults?: string): TaskState => ({
  task,
  version: "1",
  checks: [
    { check: "names", state: "passed", text: "every name is given" },
    { check: "exam", state: "passed", text: "tells the old code from the new" },
    faults === undefined
      ? { check: "faults", state: "passed", text: "noticed 4 of 4 faults" }
      : { check: "faults", state: "failed", text: faults },
    { check: "request", state: "passed", text: "the request covers it" },
    { check: "trial", state: "passed", text: "tried out" },
  ],
  triedBy: ["earlier-setup"],
});

const MORE_TASKS = [
  { slug: "print-label", title: "Print a label for a return" },
  { slug: "wishlist", title: "Share a wishlist by link" },
];

/** The first suite with enough tasks for a comparison: twenty that passed every check, and two that did not. */
const PLANNED: BenchSuiteView = {
  ...SUITE,
  description: "Changes to the checkout, each started from the commit before.",
  tasks: [...TASKS, ...MORE_TASKS].map(({ slug, title }, at) => ({
    slug,
    title,
    checks: 1 + (at % 2),
    refs: [
      {
        repository: "example-org/storefront",
        commit: `${(at + 16).toString(16)}2a9c1d07ab35e6618c0f4d2b7a9e3c5a1b2c3d`,
      },
    ],
    author:
      at % 3 === 0
        ? { kind: "person" as const }
        : {
            kind: "model" as const,
            adapter: "claude-code",
            model: "model-large",
          },
    state: standing(
      slug,
      at === 5 || at === 21 ? "2 of 4 faults were not noticed" : undefined,
    ),
  })),
};

const RUN_ID = "b-r5going";
const CONFIGURATIONS = ["high-quality", "balanced"];
const PER_TASK = 3;

type Look = "p" | "f" | "t" | "b" | "r" | "-";

/** How each trial of the first tasks stands, six to a task: two configurations, three trials each. */
const GOING = [
  "pppppf",
  "pppfpf",
  "ppppft",
  "pppppp",
  "ppfpff",
  "pfppbp",
  "pprprr",
  "rr----",
];
const EARLY = ["pppprr", "rr----"];

function trialOf(
  look: Look,
  at: Pick<BenchRunTrialView, "configuration" | "task" | "trial">,
  minutes: number,
): BenchRunTrialView {
  if (look === "-") return { ...at, state: "waiting" };
  const startedAt = minutesAgo(look === "r" ? minutes : minutes + 30);
  if (look === "r") return { ...at, state: "running", startedAt };
  const ended = {
    ...at,
    state: "ended" as const,
    startedAt,
    endedAt: minutesAgo(30),
    durationMs: minutes * 60_000,
    costUsd: 1.9,
  };
  if (look === "p") return { ...ended, outcome: "pass", ran: true };
  if (look === "b") return { ...ended, outcome: "error", ran: false };
  return {
    ...ended,
    outcome: "fail",
    ran: true,
    ...(look === "t" && { outOfTime: true, durationMs: 3_600_000 }),
  };
}

const isLook = (look: string): look is Look => "pftbr-".includes(look);

const trialsOf = (plan: readonly string[]): BenchRunTrialView[] =>
  TASKS.flatMap(({ slug }, task) =>
    Array.from({ length: PER_TASK }, (_, at) => at).flatMap((at) =>
      CONFIGURATIONS.map((configuration, column) => {
        const look = plan[task]?.charAt(column * PER_TASK + at) ?? "-";
        return trialOf(
          isLook(look) ? look : "-",
          { configuration, task: slug, trial: at + 1 },
          11 + ((task * 5 + at * 3 + column) % 14),
        );
      }),
    ),
  );

const HOUR = 3_600_000;

function runOf(
  plan: readonly string[],
  other: Partial<BenchRunResponse> = {},
): BenchRunResponse {
  const trials = trialsOf(plan);
  const ended = trials.filter(({ state }) => state === "ended");
  const left = (trials.length - ended.length) / CONFIGURATIONS.length;
  return {
    factory: SHOP,
    runId: RUN_ID,
    plan: {
      name: "review-models",
      suite: { slug: SUITE.slug, name: SUITE.name, version: "1" },
      factory: {
        commit: "b0b4634d2e8f1a5c7093e6b4d8a2f0c1e5b7d9a3",
        branch: "main",
      },
      configurations: CONFIGURATIONS,
      tasks: TASKS.map(({ slug }) => slug),
      trials: PER_TASK,
      kind: "comparison",
    },
    state: "running",
    now: false,
    queuedAt: minutesAgo(64),
    ...(other.state !== "queued" && { startedAt: minutesAgo(62) }),
    trials,
    cut: 0,
    costUsd: ended.length === 0 ? null : ended.length * 1.9,
    costUnknown: 0,
    estimate: {
      configurations: CONFIGURATIONS.map((configuration) => ({
        configuration,
        left,
        earlier: 12,
        costUsd: left * 1.9,
        durationMs: 4 * HOUR,
      })),
      costUsd: left * 3.8,
      durationMs: 8 * HOUR,
      onTop: [],
    },
    ...other,
  };
}

const QUEUED = runOf([], {
  state: "queued",
  waiting: "no place is free: the tasks that wait come first",
});
export const GOING_RUN = runOf(GOING, {
  costUnknown: 1,
  plan: {
    ...runOf([]).plan,
    leftOut: [
      { task: "print-label", reason: "faults: 2 of 4 faults were not noticed" },
    ],
  },
});
const HURRIED = { ...GOING_RUN, now: true };
const CANCELLING: BenchRunResponse = {
  ...GOING_RUN,
  state: "cancelling",
  cancelled: {
    at: minutesAgo(1),
    by: { kind: "person", name: "sam", via: "control-room" },
  },
};
const CANCELLED = runOf(
  EARLY.map((row) => row.replaceAll("r", "f")),
  {
    state: "cancelled",
    startedAt: minutesAgo(90),
    endedAt: minutesAgo(64),
    cancelled: {
      at: minutesAgo(70),
      by: { kind: "person", name: "sam", via: "control-room" },
    },
  },
);

const rowOf = (run: BenchRunResponse): BenchRunRowView => ({
  factory: SHOP,
  runId: run.runId,
  suite: SUITE.name,
  suiteSlug: SUITE.slug,
  configurations: run.plan.configurations.length,
  tasks: run.plan.tasks.length,
  trials: run.trials.length,
  state: run.state,
  costUsd: run.costUsd,
  ...(run.startedAt !== undefined && { startedAt: run.startedAt }),
  ...(run.endedAt !== undefined && { endedAt: run.endedAt }),
});

/** The page of a run in its log: what `/api/measure` says of it, and the log's own answer. */
const logged = (run: BenchRunResponse) => ({
  list: answer({
    suites: [PLANNED],
    runs: [rowOf(run)],
    runProblem: {
      runId: run.runId,
      message: `this run is ${run.state}: its report is written when it ends`,
    },
  }),
  answers: new Map<string, object>([
    [SESSION_PATH, PERSON],
    [benchRunPath(run.runId), run],
  ]),
});

const ACTED: BenchActed = {
  run: { id: RUN_ID, state: "running", now: false },
  runnerAlive: true,
};

/** The server takes the act, and the run stands so from then on. */
const taken = (after: BenchRunResponse): MadeUpAct => ({
  status: 200,
  says: ACTED,
  after: { task: "none", answers: logged(after).answers },
});

export const LOGGED = {
  queued: logged(QUEUED),
  going: { ...logged(GOING_RUN), act: taken(CANCELLING) },
  hurried: { ...logged(GOING_RUN), act: taken(HURRIED) },
  cancelling: logged(CANCELLING),
  cancelled: logged(CANCELLED),
};

/** What `/api/measure` says of the suite whose run is planned, with no run opened. */
export const PLAN_LIST = answer({ suites: [PLANNED] });
export const QUEUES: MadeUpAct = { status: 200, says: ACTED };
export const REFUSES: MadeUpAct = {
  status: 422,
  says: {
    error:
      "the folder of storefront has changes that are in no commit, and a benchmark run is of one commit: commit them, or name a branch",
    command: "ofs bench checkout",
  },
};
