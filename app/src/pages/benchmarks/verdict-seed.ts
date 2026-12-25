/**
 * Made-up runs with a verdict for the Benchmarks page, each with the trials its words
 * (`verdict-said.ts`) are of. Every name is made up.
 */
import type { BenchVerdict } from "../../../../src/measure/verdict-types.ts";
import type {
  BenchCellView,
  BenchRunView,
  BenchTrialView,
  MeasureResponse,
} from "../../../../src/ui/server/api-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import { UNBROKEN } from "../../kit/samples.ts";
import { answer, rowOf, SHOP, SUITE } from "./seed.ts";
import {
  LONG,
  NO_QUALITY,
  NO_WINNER,
  type Said,
  TRY_OUT,
  UNKNOWN_COST,
  WINNER,
} from "./verdict-said.ts";

/** Twenty tasks: as many as a comparison has at least. */
export const TASKS: readonly { slug: string; title: string }[] = [
  { slug: "push-opt-in", title: "Ask for push notifications once" },
  { slug: "scroll-restore", title: "Keep the scroll position on back" },
  { slug: "export", title: "Export the order list as a file" },
  { slug: "palette", title: "Match tags in the command list" },
  { slug: "coupon-expiry", title: "Say when a coupon has expired" },
  {
    slug: "address-check",
    title: "Check the postcode before the payment step",
  },
  { slug: "guest-orders", title: "Let a guest find an order by its number" },
  { slug: "tax-rounding", title: "Round tax once for the whole order" },
  { slug: "empty-cart", title: "Offer the last cart when this one is empty" },
  {
    slug: "retry-payment",
    title: "Try a payment again without a second order",
  },
  { slug: "stock-badge", title: "Show how many are left in stock" },
  { slug: "gift-note", title: "Keep a gift note through sign-in" },
  { slug: "currency", title: "Write prices in the shopper's currency" },
  { slug: "pickup-times", title: "List only the pickup times that are open" },
  { slug: "refund-mail", title: "Send one mail for each refund" },
  { slug: "search-typo", title: "Find a product when its name has a typo" },
  { slug: "image-order", title: "Keep the order of product pictures" },
  { slug: "bulk-edit", title: "Change the price of several products" },
  { slug: "session-end", title: "Warn before a session ends" },
  { slug: "archive-search", title: "Search the archived orders" },
];

/** One configuration: of each task, how many of its trials passed, and of how many that count. */
interface Plan {
  name: string;
  overrides: string;
  passed: string;
  counted?: string;
  /** Its mean grade, where a scorer graded the trials. */
  grade?: number;
  /** What each of its trials cost, and how long it worked. */
  usd: number;
  minutes: number;
  /** Only the last tasks reported a cost. */
  costLost?: true;
  /** How many of its failed trials ran out of time: the first ones. */
  outOfTime?: number;
}

const LAST = TASKS.length - 1;

/** The last task is the one that failed everywhere: its grades are low too. */
const gradeAt = (mean: number, task: number) =>
  Math.round(
    (task === LAST ? mean / 2 : mean + (((task * 7) % 5) - 2) * 0.03) * 100,
  ) / 100;

const trialsAt = ({ passed, counted }: Plan, task: number) => ({
  passed: Number(passed[task]),
  counted: Number(counted?.[task] ?? 3),
});

const trialOf = (
  { usd, minutes, costLost }: Plan,
  one: { task: number; at: number; passed: number; counted: number },
): BenchTrialView => {
  const { task, at, passed, counted } = one;
  const trial = { trial: at + 1 };
  if (at >= counted)
    return {
      ...trial,
      outcome: "error",
      ran: false,
      reason: "the adapter reported an error on every turn",
      durationMs: null,
      costUsd: null,
    };
  return {
    ...trial,
    outcome: at < passed ? "pass" : "fail",
    ran: true,
    durationMs: minutes * 60_000,
    costUsd: costLost && task <= 15 ? null : usd,
  };
};

/** Marks the first failed trials of a plan as out of time. */
function runOut(cells: readonly BenchCellView[], count: number): void {
  const failed = cells
    .flatMap(({ trials }) => trials)
    .filter(({ outcome }) => outcome === "fail");
  for (const trial of failed.slice(0, count)) trial.outOfTime = true;
}

/** A run of this plan, and what its report says follows from it. */
function judged(
  runId: string,
  plans: readonly Plan[],
  said: Said,
  daysAgo: number,
): BenchRunView {
  const perTask = said.trials.planned / plans.length / TASKS.length;
  const cells = plans.flatMap((plan) => {
    const own = TASKS.map(({ slug }, task) => ({
      configuration: plan.name,
      task: slug,
      trials: Array.from({ length: perTask }, (_, at) =>
        trialOf(plan, { task, at, ...trialsAt(plan, task) }),
      ),
    }));
    runOut(own, plan.outOfTime ?? 0);
    return own;
  });
  const configurations = plans.map(({ name, overrides, minutes }) => {
    const trials = cells
      .filter((cell) => cell.configuration === name)
      .flatMap((cell) => cell.trials);
    const ran = trials.filter((trial) => trial.ran);
    const costs = ran.flatMap(({ costUsd }) => costUsd ?? []);
    const pass = ran.filter(({ outcome }) => outcome === "pass").length;
    return {
      name,
      overrides,
      trials: trials.length,
      ran: ran.length,
      pass,
      fail: ran.length - pass,
      codePassRate: pass / ran.length,
      costUsd: costs.reduce((sum, usd) => sum + usd, 0),
      costReported: costs.length,
      meanDurationMs: minutes * 60_000,
    };
  });
  const verdict: BenchVerdict = {
    ...said,
    tasks: TASKS.map((task, at) => ({
      ...task,
      ...(plans.every(({ passed }) => passed[at] === "0") && { check: true }),
      cells: plans.map((plan) => ({
        configuration: plan.name,
        ...trialsAt(plan, at),
        ...(plan.grade !== undefined && { grade: gradeAt(plan.grade, at) }),
      })),
    })),
  };
  return {
    factory: SHOP,
    runId,
    suite: { slug: SUITE.slug, name: SUITE.name },
    target: SUITE.target,
    startedAt: minutesAgo(daysAgo * 24 * 60 + 500),
    endedAt: minutesAgo(daysAgo * 24 * 60),
    trialsPerTask: perTask,
    commit: "7c41e9a2b6d05f38c1e47a90b2d6f8135e0ac974",
    branch: "main",
    startedBy: "robin",
    limitSeconds: 3600,
    configurations,
    tasks: [...TASKS],
    cells,
    judge: { verdicts: 0, costUsd: null, costReported: 0 },
    chart: { points: [], omitted: [] },
    verdict,
  };
}

const CAREFUL: Plan = {
  name: "high-quality",
  overrides: "implementer: model-large",
  passed: "33332333333233333330",
  usd: 4.1,
  minutes: 25,
};
const BALANCED: Plan = {
  name: "balanced",
  overrides: "implementer: claude-code model-medium",
  passed: "33303333001320230200",
  usd: 1.9,
  minutes: 22,
};
const FAST: Plan = {
  name: "fast",
  overrides: "implementer: opencode model-small",
  passed: "13023210201013032100",
  usd: 0.55,
  minutes: 19,
};
/** The two as close as a run cannot tell apart. */
const AHEAD: Plan = { ...CAREFUL, passed: "33333233333333333000" };
const BEHIND: Plan = { ...BALANCED, passed: "33313333133323300330" };

const winner = judged(
  "b-winner",
  [
    { ...CAREFUL, grade: 0.92 },
    { ...BALANCED, grade: 0.79 },
    {
      ...FAST,
      grade: 0.64,
      passed: "13022210201013032100",
      counted: "33332333323333333333",
      outOfTime: 2,
    },
  ],
  WINNER,
  1,
);
const noWinner = judged("b-close", [AHEAD, BEHIND], NO_WINNER, 2);
const noQuality = judged(
  "b-noquality",
  [CAREFUL, BALANCED, FAST],
  NO_QUALITY,
  3,
);
const tryOut = judged(
  "b-tryout",
  [
    {
      ...BALANCED,
      passed: "11101111001110110100",
      counted: "11111111111111111111",
      minutes: 25,
    },
  ],
  TRY_OUT,
  4,
);
const unknownCost = judged(
  "b-unknown",
  [AHEAD, { ...BEHIND, costLost: true }, FAST],
  UNKNOWN_COST,
  5,
);
const long = judged(
  "b-long",
  [{ ...AHEAD, name: `configuration-${UNBROKEN}` }, BEHIND],
  LONG,
  6,
);

const RUNS = [winner, noWinner, noQuality, tryOut, unknownCost];
const opened = (run: BenchRunView): MeasureResponse =>
  answer({ runs: RUNS.map((one) => rowOf(one)), run });

export const VERDICT_WINNER = opened(winner);
export const VERDICT_NO_WINNER = opened(noWinner);
export const VERDICT_NO_QUALITY = opened(noQuality);
export const VERDICT_TRY_OUT = opened(tryOut);
export const VERDICT_UNKNOWN_COST = opened(unknownCost);
export const VERDICT_LONG = opened(long);
