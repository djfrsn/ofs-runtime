/** The states of the Benchmarks page, each at `/workbench/shell?state=benchmarks/<id>`. */
import type { MeasureResponse } from "../../../../src/ui/server/api-types.ts";
import type { PageBench, PageState } from "../bench.ts";
import type { BenchEstimateResponse } from "../../../../src/ui/server/api/bench-estimate-types.ts";
import { estimatePath } from "./estimate.ts";
import { measurePath } from "./reads.ts";
import {
  EARLIER,
  EARLIER_NONE,
  EARLIER_PARTLY,
  PLANNED,
  FIELDS_ABSENT,
  LIST,
  LONG_NAMES,
  MANY,
  NO_RUN,
  NO_SUITE,
  ONE_BROKEN,
  ONE_OF_ANOTHER_FACTORY,
  ONE_RUN,
  ONE_RUNNING,
  ONE_WITH_GAPS,
  QUEUED_RUNS,
  SEVEN,
  SHOP,
} from "./seed.ts";
import {
  VERDICT_LONG,
  VERDICT_NO_QUALITY,
  VERDICT_NO_WINNER,
  VERDICT_TRY_OUT,
  VERDICT_UNKNOWN_COST,
  VERDICT_WINNER,
} from "./verdict-seed.ts";
import { SESSION_PATH } from "../../../../src/app/act.ts";
import type { MadeUpAct } from "../bench.ts";
import { benchSourcePath } from "./bench-reads.ts";
import {
  DELEGATE,
  LOGGED,
  PERSON,
  PLAN_LIST,
  QUEUES,
  REFUSES,
  SOURCE,
} from "./run-seed.ts";
import { LONG_TRIAL, TRIAL_ANSWERS, TRIAL_AT } from "./trial-seed.ts";

/** A state of the list, or with `run` of the result of that run. */
const state = (
  name: string,
  answer: Partial<MeasureResponse>,
  run?: string,
): PageState => ({
  name,
  answers: new Map([[measurePath(SHOP.id, run ?? null), answer]]),
  ...(run !== undefined && {
    at: `benchmarks/${encodeURIComponent(answer.run?.suite.slug ?? "checkout")}/${run}`,
  }),
});

/** The form that plans a run of the answer's first suite, over what the estimate's read answers. */
function plan(
  name: string,
  answer: MeasureResponse,
  earlier: BenchEstimateResponse | undefined,
): PageState {
  const slug = answer.suites?.[0]?.slug ?? PLANNED;
  const answers = new Map<string, object>([
    [measurePath(SHOP.id, null), answer],
    [SESSION_PATH, PERSON],
    [benchSourcePath(SHOP.id), SOURCE],
  ]);
  if (earlier !== undefined) answers.set(estimatePath(SHOP.id, slug), earlier);
  return { name, at: `benchmarks/${encodeURIComponent(slug)}/new`, answers };
}

/** The form over a suite of enough tasks, and what the server does with the plan. */
function queues(name: string, act?: MadeUpAct, session = PERSON): PageState {
  const { list, answers } = LOGGED.going;
  const form = plan(name, PLAN_LIST, EARLIER);
  return {
    ...form,
    answers: new Map<string, object>([
      // The page of the run that is queued, once it is.
      [measurePath(SHOP.id, "b-r5going"), list],
      ...answers,
      ...(form.answers ?? []),
      [SESSION_PATH, session],
    ]),
    ...(act !== undefined && { act }),
  };
}

/** A run as its log has it. */
function logged(
  name: string,
  { list, answers, act }: (typeof LOGGED)["queued"] & { act?: MadeUpAct },
  session = PERSON,
): PageState {
  return {
    name,
    at: "benchmarks/checkout/b-r5going",
    answers: new Map<string, object>([
      [measurePath(SHOP.id, "b-r5going"), list],
      ...answers,
      [SESSION_PATH, session],
    ]),
    ...(act !== undefined && { act }),
  };
}

/** What stands under the run with a clear winner: its trials, or one of them. */
const underRun = (
  name: string,
  under: string,
  answers: ReadonlyMap<string, object> = TRIAL_ANSWERS,
): PageState => ({
  name,
  at: `benchmarks/checkout/b-winner/${under}`,
  answers: new Map<string, object>([
    [measurePath(SHOP.id, "b-winner"), VERDICT_WINNER],
    ...answers,
  ]),
});

export const BENCH: PageBench = new Map([
  ["runs", state("Runs", LIST)],
  ["queued-runs", state("Runs queued, going on and cancelled", QUEUED_RUNS)],
  [
    "second-suite",
    {
      name: "The second suite, never run",
      at: "benchmarks/smoke",
      answers: new Map([[measurePath(SHOP.id, null), LIST]]),
    },
  ],
  ["no-run", state("No run", NO_RUN)],
  ["no-suite", state("No run and no suite", NO_SUITE)],
  ["many", state("Sixty runs", MANY)],
  ["long-names", state("Long names", LONG_NAMES)],
  [
    "fields-absent",
    state("A server that does not say everything", FIELDS_ABSENT),
  ],
  ["result", state("The result of a run", ONE_RUN, "b-k3m9qa")],
  [
    "result-gaps",
    state(
      "A result with a cost not reported and a configuration that did not run",
      ONE_WITH_GAPS,
      "b-p7wd2c",
    ),
  ],
  ["result-seven", state("A result of seven configurations", SEVEN, "b-seven")],
  [
    "result-long-names",
    state("A result with long names", LONG_NAMES, "b-longnames"),
  ],
  [
    "result-unreadable",
    state("A run whose report cannot be read", ONE_BROKEN, "b-x4hn8s"),
  ],
  [
    "result-going-on",
    state("A run that is going on, not in the queue", ONE_RUNNING, "b-r5going"),
  ],
  ["run-queued", logged("A run that waits", LOGGED.queued)],
  ["run-going", logged("A run that goes on", LOGGED.going)],
  ["run-hurried", logged("A run that is put first", LOGGED.hurried)],
  [
    "run-delegate",
    logged("A run that goes on, for a delegate", LOGGED.going, DELEGATE),
  ],
  [
    "run-cancelling",
    logged("A run that is being cancelled", LOGGED.cancelling),
  ],
  ["run-cancelled", logged("A run that was cancelled", LOGGED.cancelled)],
  ["trials", underRun("The trials of a run", "trials")],
  [
    "trials-of-one",
    underRun("The trials of one configuration", "balanced/trials"),
  ],
  ["trial-failed", underRun("A trial that failed", TRIAL_AT.failed)],
  ["trial-never", underRun("A trial that never started", TRIAL_AT.never)],
  ["trial-running", underRun("A trial that is running", TRIAL_AT.running)],
  [
    "trial-long-names",
    underRun("A trial with long names", TRIAL_AT.failed, LONG_TRIAL),
  ],
  [
    "result-elsewhere",
    state("A run of another factory", ONE_OF_ANOTHER_FACTORY, "b-elsewhere"),
  ],
  [
    "verdict-winner",
    state("A run with a clear winner", VERDICT_WINNER, "b-winner"),
  ],
  [
    "verdict-no-winner",
    state("A run with no clear winner", VERDICT_NO_WINNER, "b-close"),
  ],
  [
    "verdict-no-quality",
    state(
      "A run with a winner and no quality score",
      VERDICT_NO_QUALITY,
      "b-noquality",
    ),
  ],
  ["verdict-try-out", state("A try-out", VERDICT_TRY_OUT, "b-tryout")],
  [
    "verdict-unknown-cost",
    state(
      "A run with a cost not known for all trials",
      VERDICT_UNKNOWN_COST,
      "b-unknown",
    ),
  ],
  [
    "verdict-long-names",
    state("A run with a verdict and long names", VERDICT_LONG, "b-long"),
  ],
  ["new-run", plan("A new run, with what earlier trials took", LIST, EARLIER)],
  [
    "new-run-partly",
    plan("A new run, with part of it never run", LIST, EARLIER_PARTLY),
  ],
  [
    "new-run-no-estimate",
    plan("A new run of a suite that never ran", LIST, EARLIER_NONE),
  ],
  ["new-run-twenty", queues("A new run of enough tasks", QUEUES)],
  [
    "new-run-refused",
    queues("A new run whose plan the runtime refuses", REFUSES),
  ],
  [
    "new-run-delegate",
    queues("A new run, for a delegate", undefined, DELEGATE),
  ],
  [
    "new-run-long-names",
    plan("A new run, long names", LONG_NAMES, EARLIER_NONE),
  ],
  [
    "new-run-no-suite",
    plan("A new run of a suite the factory does not have", NO_SUITE, undefined),
  ],
  ["cannot-be-read", state("An answer that cannot be read", {})],
  ["loading", { name: "Loading", server: "not yet" }],
  ["unavailable", { name: "Unavailable", server: "no" }],
]);
