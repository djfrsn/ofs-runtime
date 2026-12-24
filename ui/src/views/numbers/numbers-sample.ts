/**
 * Answers of `/api/numbers` for the tests: the fixture home's numbers over all time, and the
 * changes the tests make to them. Values are the ones the real server sends for the fixture.
 */
import type {
  MeasureView,
  NumbersGroupView,
  NumbersResponse,
} from "../../../../src/ui/server/api-types.ts";

const COMPLETED = ["t-7ser7n", "t-e6apgq", "t-rznhuw", "t-wrk3mc", "t-xdjm52"];

function m(value: number | null, tasks: readonly string[] = []): MeasureView {
  return { value, tasks: [...tasks] };
}

export function sampleGroup(
  over: Partial<NumbersGroupView> = {},
): NumbersGroupView {
  return {
    key: "",
    tasks: 7,
    completed: m(5, COMPLETED),
    failed: m(1, ["t-4btyks"]),
    failedResolved: m(0),
    cancelled: m(1, ["t-j5jb48"]),
    cost: {
      sum: m(0.7313, COMPLETED),
      median: m(0.1201, COMPLETED),
      estimated: m(null),
      turnsEstimated: m(null),
      tasksNotReported: m(0),
      turnsNotReported: m(9, COMPLETED),
    },
    interventions: {
      gateAnswers: { count: m(8, COMPLETED), mean: 8 / 7 },
      gateAnswersPerson: { count: m(1, ["t-7ser7n"]), mean: 1 / 7 },
      gateAnswersNonInteractive: { count: m(7, COMPLETED.slice(1)), mean: 1 },
      kickbacks: { count: m(1, ["t-e6apgq"]), mean: 1 / 7 },
      retries: { count: m(1, ["t-rznhuw"]), mean: 1 / 7 },
      cancels: { count: m(1, ["t-j5jb48"]), mean: 1 / 7 },
    },
    clean: { share: m(3 / 7, ["t-7ser7n", "t-wrk3mc", "t-xdjm52"]), of: 7 },
    timeToCompletion: {
      median: m(50_000, COMPLETED),
      p90: m(16_230_000, COMPLETED),
    },
    rework: {
      stages: [
        { name: "implement", value: 1, tasks: ["t-e6apgq"] },
        { name: "plan", value: 1, tasks: ["t-e6apgq"] },
      ],
      rejectedOutputs: m(7, ["t-e6apgq", "t-rznhuw"]),
      failedChecks: [{ name: "change-file", value: 6, tasks: ["t-rznhuw"] }],
    },
    ...over,
  };
}

/** Every definition the page shows, one line each, as the server words them. */
export const SAMPLE_DEFINITIONS = {
  range:
    "A task counts in a range by the time of its last terminal event: the event that set its final status of completed, failed or cancelled.",
  scope: "One registered factory, or every registered factory together.",
  split:
    "The worker, model or adapter of the task’s last stage turn (a judge’s turn does not count); a task whose log records none is in the group “not recorded”.",
  completed: "def completed",
  failed: "def failed",
  cancelled: "def cancelled",
  costSum:
    "The sum of usage.costUsd over every agent turn; a turn whose adapter reported no cost is never counted as zero.",
  costMedian: "def costMedian",
  costTasksNotReported: "def costTasksNotReported",
  costTurnsNotReported: "def costTurnsNotReported",
  gateAnswers: "def gateAnswers",
  gateAnswersPerson: "def gateAnswersPerson",
  gateAnswersNonInteractive: "def gateAnswersNonInteractive",
  kickbacks: "def kickbacks",
  retries: "def retries",
  cancels: "def cancels",
  clean: "def clean",
  ttcMedian: "def ttcMedian",
  ttcP90: "def ttcP90",
  rework: "Rework is how often a task was sent back.",
  reworkStages: "def reworkStages",
  rejectedOutputs: "def rejectedOutputs",
  failedChecks: "def failedChecks",
  denials: "def denials",
} satisfies Record<string, string>;

export function sampleNumbers(
  over: Partial<NumbersResponse> = {},
): NumbersResponse {
  return {
    now: "2026-03-08T12:00:00.000Z",
    range: {
      kind: "all",
      label: "All",
      from: "1970-01-01T00:00:00.000Z",
      to: "2026-03-08T11:59:59.999Z",
      allTime: true,
    },
    finished: {
      first: "2026-03-02T09:00:47.000Z",
      last: "2026-03-07T13:00:51.000Z",
    },
    split: "none",
    factories: [
      { id: "storefront-1", name: "storefront" },
      { id: "docs-2", name: "docs-site" },
    ],
    tasks: 7,
    finishedEver: 7,
    total: sampleGroup(),
    groups: [],
    denials: [
      {
        name: "echo",
        value: 3,
        tasks: ["t-4btyks"],
        examples: ['echo "<script>alert(1)</script>" > index.html'],
      },
      {
        name: "rm",
        value: 3,
        tasks: ["t-4btyks"],
        examples: ["rm -rf build && npm run build"],
        reasons: [
          { reason: "destructive command outside the workspace", count: 2 },
          { reason: "no deploys from agents", count: 1 },
        ],
      },
    ],
    definitions: { ...SAMPLE_DEFINITIONS },
    ...over,
  };
}

/** A range in which nothing finished: every count zero, every value the log has none of null. */
export function emptyNumbers(
  over: Partial<NumbersResponse> = {},
): NumbersResponse {
  return sampleNumbers({
    range: {
      kind: "today",
      label: "Today",
      from: "2026-03-08T00:00:00.000Z",
      to: "2026-03-08T11:59:59.999Z",
    },
    tasks: 0,
    total: sampleGroup({ tasks: 0 }),
    denials: [],
    ...over,
  });
}
