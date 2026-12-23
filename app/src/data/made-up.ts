/**
 * A made-up answer to `/api/overview`, whole as the server gives it, for the workbench and the
 * tests: the frame's states and the pages' are made from it. Every name in it is made up.
 */
import type {
  CostView,
  FactoryCardView,
  FactoryRefView,
  GateView,
  OverviewResponse,
} from "../../../src/ui/server/api-types.ts";

/** Factory ids end in eight hexadecimal digits, as the runtime makes them. */
export const madeUpId = (name: string, at: number) =>
  `${name}-${(at + 1).toString(16).padStart(8, "0")}`;

/** That many minutes before the time it is in the made-up answers. */
export const minutesAgo = (minutes: number) =>
  new Date(Date.UTC(2026, 0, 15, 10, 42) - minutes * 60_000).toISOString();

export const madeUpCost = (
  usd: number | null,
  other: Partial<CostView> = {},
): CostView => ({
  usd,
  reported: usd === null ? 0 : 12,
  estimatedUsd: null,
  estimated: 0,
  notReported: 0,
  inputTokens: null,
  outputTokens: null,
  ...other,
});

/** The card of the factory that is registered at that place. */
export const madeUpCard = (
  name: string,
  at: number,
  other: Partial<FactoryCardView> = {},
): FactoryCardView => ({
  id: madeUpId(name, at),
  name,
  repositories: [`example-org/${name}`],
  counts: {
    queued: 1,
    running: 2,
    waiting_gate: 0,
    waiting_retry: 0,
    completed: 48,
    failed: 0,
    cancelled: 3,
  },
  openGates: 0,
  cost: { today: madeUpCost(4.2), week: madeUpCost(37.85) },
  completedWeek: 9,
  thingsToFix: 0,
  fileErrors: 0,
  ...other,
});

export const madeUpGate = (
  { id, name }: FactoryRefView,
  task: string,
  other: Partial<GateView> = {},
): GateView => ({
  id: `g-${task}`,
  factory: { id, name },
  taskId: `t-${task}`,
  taskTitle: "Made up",
  stage: "implement",
  gate: "ship",
  question: "Ship this change?",
  presented: "",
  expectedOutputs: "",
  mode: "completion",
  openedAt: minutesAgo(0),
  answerCommands: [],
  ...other,
});

export const madeUpOverview = (
  other: Partial<OverviewResponse> = {},
): OverviewResponse => ({
  now: minutesAgo(0),
  machine: { slotsUsed: 2, limit: 4, runtimeAlive: true },
  gates: [],
  failed: [],
  held: [],
  factories: [],
  problems: [],
  registered: 0,
  queued: 3,
  ...other,
});
