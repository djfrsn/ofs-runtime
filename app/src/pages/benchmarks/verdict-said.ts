/**
 * What `src/measure/verdict.ts` says of each run of `verdict-seed.ts`: its words and its ranges, as
 * a report has them. `test/ui/verdict-fixtures.test.ts` holds them to it.
 */
import type { BenchVerdict } from "../../../../src/measure/verdict-types.ts";
import { UNBROKEN } from "../../kit/samples.ts";

/** A verdict without its tasks, which follow from the plan. */
export type Said = Omit<BenchVerdict, "tasks">;

export const WINNER: Said = {
  summary:
    "high-quality passed 55 of 60 trials, balanced 34 of 60 and fast 24 of 58. A trial of high-quality cost $4.10, of balanced $1.90 and of fast $0.55. 2 trials ran out of time and score 0, and 2 trials never started and are left out.",
  trials: {
    counted: 178,
    planned: 180,
    notes: [
      "2 ran out of time and score 0",
      "2 never started: the provider refused",
    ],
  },
  overall: "Overall is the average of correctness and quality.",
  configurations: [
    {
      name: "high-quality",
      passed: 55,
      counted: 60,
      correctness: {
        value: 0.916667,
        text: "55 of 60, likely between 80% and 100%",
        range: { low: 0.8, high: 1 },
      },
      overall: {
        value: 0.906083,
        text: "Likely between 0.82 and 0.96",
        range: { low: 0.823917, high: 0.95775 },
      },
      cost: { usd: 4.1, known: true, text: "$4.10", note: "A trial" },
      outOfTime: 0,
      time: "25m",
      quality: {
        value: 0.8955,
        text: "Likely between 0.84 and 0.93",
        range: { low: 0.8405, high: 0.932 },
      },
      judge: "Same model",
    },
    {
      name: "balanced",
      passed: 34,
      counted: 60,
      correctness: {
        value: 0.566667,
        text: "34 of 60, likely between 37% and 77%",
        range: { low: 0.366667, high: 0.766667 },
      },
      overall: {
        value: 0.667833,
        text: "Likely between 0.56 and 0.77",
        range: { low: 0.558833, high: 0.77225 },
      },
      cost: { usd: 1.9, known: true, text: "$1.90", note: "A trial" },
      outOfTime: 0,
      time: "22m",
      quality: {
        value: 0.769,
        text: "Likely between 0.72 and 0.80",
        range: { low: 0.721, high: 0.802 },
      },
      judge: "Same company",
    },
    {
      name: "fast",
      passed: 24,
      counted: 58,
      correctness: {
        value: 0.413793,
        text: "24 of 58, likely between 25% and 58%",
        range: { low: 0.254237, high: 0.578947 },
      },
      overall: {
        value: 0.517328,
        text: "Likely between 0.43 and 0.60",
        range: { low: 0.433983, high: 0.601724 },
      },
      cost: { usd: 0.55, known: true, text: "$0.55", note: "A trial" },
      outOfTime: 2,
      time: "19m",
      quality: {
        value: 0.620862,
        text: "Likely between 0.58 and 0.65",
        range: { low: 0.58, high: 0.651695 },
      },
      judge: "Other company",
    },
  ],
  recommendation: {
    lead: { of: "high-quality", over: "balanced", low: 0.1365, high: 0.346583 },
    cheapest: {
      name: "balanced",
      value: "0.67 · $1.90",
      text: "The cheapest with at least half of its trials right: 34 of 60.",
    },
    winner: "high-quality",
    text: "55 of 60 trials passed, likely between 80% and 100%. Its lead over balanced is likely between 14 and 35 points of Overall.",
    efficient: {
      name: "high-quality",
      value: "0.91 · $4.10",
      text: "Every other configuration was shown to be worse.",
    },
    trades: [
      "balanced: 24 points lower, for 46% of the cost",
      "fast: 39 points lower, for 13% of the cost",
    ],
  },
  quality: { scorer: "quality", judge: "judge-large" },
  check:
    "Search the archived orders failed in every configuration. It counts as failed: look whether the fault is in the task.",
};

export const NO_WINNER: Said = {
  summary:
    "high-quality passed 50 of 60 trials and balanced 46 of 60. A trial of high-quality cost $4.10 and of balanced $1.90.",
  trials: { counted: 120, planned: 120, notes: [] },
  overall:
    "Overall is correctness alone: no validated scorer graded the trials.",
  configurations: [
    {
      name: "high-quality",
      passed: 50,
      counted: 60,
      correctness: {
        value: 0.833333,
        text: "50 of 60, likely between 67% and 98%",
        range: { low: 0.666667, high: 0.983333 },
      },
      overall: {
        value: 0.833333,
        text: "50 of 60, likely between 67% and 98%",
        range: { low: 0.666667, high: 0.983333 },
      },
      cost: { usd: 4.1, known: true, text: "$4.10", note: "A trial" },
      outOfTime: 0,
      time: "25m",
    },
    {
      name: "balanced",
      passed: 46,
      counted: 60,
      correctness: {
        value: 0.766667,
        text: "46 of 60, likely between 58% and 92%",
        range: { low: 0.583333, high: 0.916667 },
      },
      overall: {
        value: 0.766667,
        text: "46 of 60, likely between 58% and 92%",
        range: { low: 0.583333, high: 0.916667 },
      },
      cost: { usd: 1.9, known: true, text: "$1.90", note: "A trial" },
      outOfTime: 0,
      time: "22m",
    },
  ],
  recommendation: {
    lead: { of: "high-quality", over: "balanced", low: -0.15, high: 0.283333 },
    cheapest: {
      name: "balanced",
      value: "0.77 · $1.90",
      text: "The cheapest with at least half of its trials right: 46 of 60.",
    },
    text: "high-quality passed 50 of 60 trials and balanced 46 of 60. high-quality could still be up to 28 points better, or balanced up to 15 points.",
    efficient: {
      name: "balanced",
      value: "0.77 · $1.90",
      text: "The cheapest of those the run cannot tell apart: high-quality and balanced.",
    },
    trades: [],
  },
  check:
    "Search the archived orders failed in every configuration. It counts as failed: look whether the fault is in the task.",
};

export const NO_QUALITY: Said = {
  summary:
    "high-quality passed 55 of 60 trials, balanced 34 of 60 and fast 25 of 60. A trial of high-quality cost $4.10, of balanced $1.90 and of fast $0.55.",
  trials: { counted: 180, planned: 180, notes: [] },
  overall:
    "Overall is correctness alone: the judge that graded the trials is not validated, so its grades are not shown.",
  configurations: [
    {
      name: "high-quality",
      passed: 55,
      counted: 60,
      correctness: {
        value: 0.916667,
        text: "55 of 60, likely between 80% and 100%",
        range: { low: 0.8, high: 1 },
      },
      overall: {
        value: 0.916667,
        text: "55 of 60, likely between 80% and 100%",
        range: { low: 0.8, high: 1 },
      },
      cost: { usd: 4.1, known: true, text: "$4.10", note: "A trial" },
      outOfTime: 0,
      time: "25m",
    },
    {
      name: "balanced",
      passed: 34,
      counted: 60,
      correctness: {
        value: 0.566667,
        text: "34 of 60, likely between 37% and 77%",
        range: { low: 0.366667, high: 0.766667 },
      },
      overall: {
        value: 0.566667,
        text: "34 of 60, likely between 37% and 77%",
        range: { low: 0.366667, high: 0.766667 },
      },
      cost: { usd: 1.9, known: true, text: "$1.90", note: "A trial" },
      outOfTime: 0,
      time: "22m",
    },
    {
      name: "fast",
      passed: 25,
      counted: 60,
      correctness: {
        value: 0.416667,
        text: "25 of 60, likely between 25% and 58%",
        range: { low: 0.25, high: 0.583333 },
      },
      overall: {
        value: 0.416667,
        text: "25 of 60, likely between 25% and 58%",
        range: { low: 0.25, high: 0.583333 },
      },
      cost: { usd: 0.55, known: true, text: "$0.55", note: "A trial" },
      outOfTime: 0,
      time: "19m",
    },
  ],
  recommendation: {
    lead: { of: "high-quality", over: "balanced", low: 0.15, high: 0.566667 },
    cheapest: {
      name: "balanced",
      value: "0.57 · $1.90",
      text: "The cheapest with at least half of its trials right: 34 of 60.",
    },
    winner: "high-quality",
    text: "55 of 60 trials passed, likely between 80% and 100%. Its lead over balanced is likely between 15 and 57 points of correctness.",
    efficient: {
      name: "high-quality",
      value: "0.92 · $4.10",
      text: "Every other configuration was shown to be worse.",
    },
    trades: [
      "balanced: 35 points lower, for 46% of the cost",
      "fast: 50 points lower, for 13% of the cost",
    ],
  },
  check:
    "Search the archived orders failed in every configuration. It counts as failed: look whether the fault is in the task.",
};

export const TRY_OUT: Said = {
  summary: "balanced passed 13 of 20 trials. A trial of balanced cost $1.90.",
  trials: { counted: 20, planned: 20, notes: [] },
  overall:
    "Overall is correctness alone: no validated scorer graded the trials.",
  configurations: [
    {
      name: "balanced",
      passed: 13,
      counted: 20,
      correctness: { value: 0.65, text: "13 of 20" },
      overall: { value: 0.65, text: "13 of 20" },
      cost: { usd: 1.9, known: true, text: "$1.90", note: "A trial" },
      outOfTime: 0,
      time: "25m",
    },
  ],
  why: "This is a try-out: one configuration with one trial for each task. It compares nothing.",
  check:
    "7 tasks failed in every configuration: Match tags in the command list, Offer the last cart when this one is empty, Try a payment again without a second order, List only the pickup times that are open, Keep the order of product pictures, Warn before a session ends and Search the archived orders. They count as failed: look whether the fault is in the tasks.",
};

export const UNKNOWN_COST: Said = {
  summary:
    "high-quality passed 50 of 60 trials, balanced 46 of 60 and fast 25 of 60. A trial of high-quality cost $4.10, of balanced ≥ $0.38 and of fast $0.55.",
  trials: { counted: 180, planned: 180, notes: [] },
  overall:
    "Overall is correctness alone: no validated scorer graded the trials.",
  configurations: [
    {
      name: "high-quality",
      passed: 50,
      counted: 60,
      correctness: {
        value: 0.833333,
        text: "50 of 60, likely between 67% and 98%",
        range: { low: 0.666667, high: 0.983333 },
      },
      overall: {
        value: 0.833333,
        text: "50 of 60, likely between 67% and 98%",
        range: { low: 0.666667, high: 0.983333 },
      },
      cost: { usd: 4.1, known: true, text: "$4.10", note: "A trial" },
      outOfTime: 0,
      time: "25m",
    },
    {
      name: "balanced",
      passed: 46,
      counted: 60,
      correctness: {
        value: 0.766667,
        text: "46 of 60, likely between 58% and 92%",
        range: { low: 0.583333, high: 0.916667 },
      },
      overall: {
        value: 0.766667,
        text: "46 of 60, likely between 58% and 92%",
        range: { low: 0.583333, high: 0.916667 },
      },
      cost: {
        usd: 0.38,
        known: false,
        text: "≥ $0.38",
        note: "Known for 12 of 60 trials",
      },
      outOfTime: 0,
      time: "22m",
    },
    {
      name: "fast",
      passed: 25,
      counted: 60,
      correctness: {
        value: 0.416667,
        text: "25 of 60, likely between 25% and 58%",
        range: { low: 0.25, high: 0.583333 },
      },
      overall: {
        value: 0.416667,
        text: "25 of 60, likely between 25% and 58%",
        range: { low: 0.25, high: 0.583333 },
      },
      cost: { usd: 0.55, known: true, text: "$0.55", note: "A trial" },
      outOfTime: 0,
      time: "19m",
    },
  ],
  recommendation: {
    lead: { of: "high-quality", over: "balanced", low: -0.15, high: 0.283333 },
    cheapest: {
      text: "Not said: what balanced costs is not known for all of its trials, and it could be the cheapest.",
    },
    unknownCost:
      "What a trial of balanced costs is not known for all of its trials (known for 12 of 60 trials).",
    text: "high-quality passed 50 of 60 trials and balanced 46 of 60. high-quality could still be up to 28 points better, or balanced up to 15 points.",
    efficient: {
      text: "Not said: what balanced costs is not known for all of its trials, and it could be the cheapest.",
    },
    trades: [],
  },
  check:
    "Search the archived orders failed in every configuration. It counts as failed: look whether the fault is in the task.",
};

export const LONG: Said = {
  summary: `configuration-${UNBROKEN} passed 50 of 60 trials and balanced 46 of 60. A trial of configuration-${UNBROKEN} cost $4.10 and of balanced $1.90.`,
  trials: { counted: 120, planned: 120, notes: [] },
  overall:
    "Overall is correctness alone: no validated scorer graded the trials.",
  configurations: [
    {
      name: `configuration-${UNBROKEN}`,
      passed: 50,
      counted: 60,
      correctness: {
        value: 0.833333,
        text: "50 of 60, likely between 67% and 98%",
        range: { low: 0.666667, high: 0.983333 },
      },
      overall: {
        value: 0.833333,
        text: "50 of 60, likely between 67% and 98%",
        range: { low: 0.666667, high: 0.983333 },
      },
      cost: { usd: 4.1, known: true, text: "$4.10", note: "A trial" },
      outOfTime: 0,
      time: "25m",
    },
    {
      name: "balanced",
      passed: 46,
      counted: 60,
      correctness: {
        value: 0.766667,
        text: "46 of 60, likely between 58% and 92%",
        range: { low: 0.583333, high: 0.916667 },
      },
      overall: {
        value: 0.766667,
        text: "46 of 60, likely between 58% and 92%",
        range: { low: 0.583333, high: 0.916667 },
      },
      cost: { usd: 1.9, known: true, text: "$1.90", note: "A trial" },
      outOfTime: 0,
      time: "22m",
    },
  ],
  recommendation: {
    lead: {
      of: `configuration-${UNBROKEN}`,
      over: "balanced",
      low: -0.15,
      high: 0.283333,
    },
    cheapest: {
      name: "balanced",
      value: "0.77 · $1.90",
      text: "The cheapest with at least half of its trials right: 46 of 60.",
    },
    text: `configuration-${UNBROKEN} passed 50 of 60 trials and balanced 46 of 60. configuration-${UNBROKEN} could still be up to 28 points better, or balanced up to 15 points.`,
    efficient: {
      name: "balanced",
      value: "0.77 · $1.90",
      text: `The cheapest of those the run cannot tell apart: configuration-${UNBROKEN} and balanced.`,
    },
    trades: [],
  },
  check:
    "Search the archived orders failed in every configuration. It counts as failed: look whether the fault is in the task.",
};
