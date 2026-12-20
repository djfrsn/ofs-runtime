/**
 * Made-up data for the kit page: every state a component can be in, with no server behind it.
 * Some texts hold markup on purpose; the page must show it as text.
 */
import type {
  CostView,
  FactoryCardView,
  GateView,
} from "../../../../src/ui/server/api-types.ts";

export const SAMPLE_NOW = "2026-03-08T12:00:00.000Z";

const reported: CostView = {
  usd: 1.84,
  reported: 12,
  estimatedUsd: null,
  estimated: 0,
  notReported: 0,
  inputTokens: 120_000,
  outputTokens: 18_000,
};

const partly: CostView = {
  usd: 0.42,
  reported: 3,
  estimatedUsd: null,
  estimated: 0,
  notReported: 2,
  inputTokens: 30_000,
  outputTokens: 4_000,
};

/** Nothing reported a cost, but every turn's model has a price: an estimate, marked as one. */
const estimated: CostView = {
  usd: null,
  reported: 0,
  estimatedUsd: 0.0123,
  estimated: 4,
  notReported: 0,
  inputTokens: 44_000,
  outputTokens: 3_200,
};

const unreported: CostView = {
  usd: null,
  reported: 0,
  estimatedUsd: null,
  estimated: 0,
  notReported: 4,
  inputTokens: null,
  outputTokens: null,
};

const noTurns: CostView = {
  usd: null,
  reported: 0,
  estimatedUsd: null,
  estimated: 0,
  notReported: 0,
  inputTokens: null,
  outputTokens: null,
};

export const SAMPLE_COSTS = {
  reported,
  partly,
  estimated,
  unreported,
  noTurns,
};

export const SAMPLE_GATE: GateView = {
  factory: { id: "f-docs", name: "docs-site" },
  id: "g-sample",
  taskId: "t-sample1",
  taskTitle: "Rewrite the install guide for the new CLI",
  stage: "review",
  gate: "ship",
  question: "Ship this change?\nThe proof plan lists three checks; all passed.",
  presented: "Changed docs/install.md <script>alert(1)</script>",
  expectedOutputs: "",
  answers: ["yes", "no"],
  mode: "completion",
  openedAt: "2026-03-08T09:30:00.000Z",
  answerCommands: ["ofs answer g-sample yes", "ofs answer g-sample no"],
};

export const SAMPLE_FREE_GATE: GateView = {
  factory: SAMPLE_GATE.factory,
  taskId: SAMPLE_GATE.taskId,
  taskTitle: SAMPLE_GATE.taskTitle,
  stage: "plan",
  openedAt: SAMPLE_GATE.openedAt,
  id: "g-free",
  gate: "clarify",
  question: "Which database should the migration target?",
  presented: "",
  expectedOutputs: "the name of a database",
  mode: "requested",
  answerCommands: ['ofs answer g-free "<text>"'],
};

export const SAMPLE_FACTORIES: readonly FactoryCardView[] = [
  {
    id: "f-web",
    name: "web-app",
    repositories: ["acme/web", "acme/api"],
    counts: {
      queued: 2,
      running: 1,
      waiting_gate: 1,
      waiting_retry: 1,
      completed: 14,
      failed: 1,
      cancelled: 0,
    },
    openGates: 1,
    cost: { today: partly, week: reported },
  },
  {
    id: "f-docs",
    name: "docs-site",
    repositories: [],
    counts: {
      queued: 0,
      running: 0,
      waiting_gate: 0,
      waiting_retry: 0,
      completed: 3,
      failed: 0,
      cancelled: 1,
    },
    openGates: 0,
    cost: { today: noTurns, week: unreported },
  },
  {
    id: "f-new",
    name: "release-train",
    repositories: ["acme/release"],
    counts: {
      queued: 0,
      running: 0,
      waiting_gate: 0,
      waiting_retry: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
    },
    openGates: 0,
    cost: { today: noTurns, week: noTurns },
    fresh: true,
  },
];

export interface SampleRow {
  readonly id: string;
  readonly title: string;
  readonly cost: CostView;
}

export const SAMPLE_ROWS: readonly SampleRow[] = [
  { id: "t-a1", title: "Add the export button", cost: reported },
  { id: "t-b2", title: "<img src=x> is shown as text", cost: unreported },
  { id: "t-c3", title: "Fix the flaky check", cost: partly },
];
