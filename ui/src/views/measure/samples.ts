/**
 * Answers of `/api/measure` for the tests: the fixture home's run (three configurations over two
 * tasks, one refused by its provider) and the two scorers, with builders for the other cases.
 */
import type {
  BenchRunRowView,
  BenchRunView,
  BenchTrialView,
  MeasureResponse,
  ScorerRowView,
} from "../../../../src/ui/server/api-types.ts";

const DOCS = { id: "docs-site-1", name: "docs-site" };

export const PROVIDER_ERROR =
  'the reply was a provider error: {"code":"model_not_found","message":"<script>alert(1)</script>"}';

export function trial(over: Partial<BenchTrialView> = {}): BenchTrialView {
  return {
    trial: 1,
    outcome: "pass",
    ran: true,
    durationMs: 3000,
    costUsd: 0.0177,
    judge: "pass, unvalidated",
    ...over,
  };
}

export function scorer(over: Partial<ScorerRowView> = {}): ScorerRowView {
  return {
    factory: DOCS,
    slug: "clarity",
    name: "Clarity",
    validated: false,
    state:
      "no agreement record yet: run ofs score agreement <scorer> --labels <file>",
    verdicts: 2,
    passed: 1,
    passRate: 0.5,
    last: [
      {
        taskId: "t-9xqbc9",
        target: "worker implementer",
        label: "clear",
        passed: true,
        reason: "The page is short and direct.",
        at: "2026-03-08T09:00:03.000Z",
      },
      {
        taskId: "t-ccb2wn",
        target: "stage review",
        label: "muddled",
        passed: false,
        reason: "",
        at: "2026-03-07T18:00:03.000Z",
      },
    ],
    ...over,
  };
}

export function runRow(over: Partial<BenchRunRowView> = {}): BenchRunRowView {
  return {
    factory: DOCS,
    runId: "b-73xj39",
    suite: "Smoke",
    startedAt: "2026-03-08T10:00:00.000Z",
    configurations: 3,
    tasks: 2,
    trials: 6,
    ...over,
  };
}

export function run(over: Partial<BenchRunView> = {}): BenchRunView {
  return {
    factory: DOCS,
    runId: "b-73xj39",
    suite: { slug: "smoke", name: "Smoke" },
    target: "worker implementer",
    startedAt: "2026-03-08T10:00:00.000Z",
    endedAt: "2026-03-08T10:05:00.000Z",
    trialsPerTask: 1,
    judgeModel: "fixture-judge",
    configurations: [
      {
        name: "careful",
        overrides: "implementer: fixture-careful",
        trials: 2,
        ran: 2,
        pass: 2,
        fail: 0,
        codePassRate: 1,
        costUsd: 0.039099999999999996,
        costReported: 2,
        meanDurationMs: 2500,
      },
      {
        name: "thrifty",
        overrides: "implementer: fixture-thrifty",
        trials: 2,
        ran: 2,
        pass: 1,
        fail: 1,
        codePassRate: 0.5,
        costUsd: 0.0135,
        costReported: 1,
        meanDurationMs: 2000,
      },
      {
        name: "fast",
        overrides: "implementer: fixture-fast",
        trials: 2,
        ran: 1,
        pass: 1,
        fail: 0,
        codePassRate: 1,
        costUsd: null,
        costReported: 0,
        meanDurationMs: null,
      },
    ],
    tasks: [
      { slug: "hello", title: "Write a hello page" },
      { slug: "greeting", title: "" },
    ],
    cells: [
      { configuration: "careful", task: "hello", trials: [trial()] },
      {
        configuration: "careful",
        task: "greeting",
        trials: [trial({ costUsd: 0.0214 })],
      },
      { configuration: "thrifty", task: "hello", trials: [trial()] },
      {
        configuration: "thrifty",
        task: "greeting",
        trials: [
          trial({
            outcome: "fail",
            reason: "failed checks: page",
            judge: "fail, unvalidated",
          }),
        ],
      },
      {
        configuration: "fast",
        task: "hello",
        trials: [trial({ costUsd: null })],
      },
      {
        configuration: "fast",
        task: "greeting",
        trials: [
          trial({
            outcome: "error",
            ran: false,
            costUsd: null,
            reason: PROVIDER_ERROR,
            judge: "not run (the trial did not run)",
          }),
        ],
      },
    ],
    judge: { verdicts: 5, costUsd: 0.021, costReported: 5 },
    chart: {
      points: [
        { configuration: "careful", costUsd: 0.0391, passRate: 1, ran: 2 },
        { configuration: "thrifty", costUsd: 0.0135, passRate: 0.5, ran: 2 },
      ],
      omitted: [{ configuration: "fast", reason: "cost not reported" }],
    },
    ...over,
  };
}

export function measure(over: Partial<MeasureResponse> = {}): MeasureResponse {
  return {
    now: "2026-03-08T12:00:00.000Z",
    factories: [DOCS],
    scorers: [
      scorer(),
      scorer({
        slug: "docs-quality",
        name: "Docs quality",
        validated: true,
        state: "agreement 100% on n=1 meets the thresholds",
        passed: 2,
        passRate: 1,
        agreement: {
          n: 1,
          agreement: 1,
          kappa: null,
          minSamples: 1,
          minAgreement: 0.5,
          computedAt: "2026-03-08T08:00:00.000Z",
        },
      }),
    ],
    runs: [runRow()],
    run: run(),
    ...over,
  };
}

/** An answer that shows no run (none asked for could be shown). */
export function measureWithoutRun(
  over: Partial<MeasureResponse> = {},
): MeasureResponse {
  const data = measure(over);
  delete data.run;
  return data;
}
