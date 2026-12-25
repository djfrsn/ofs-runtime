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
import type { HeadlinesResponse } from "../../../src/ui/server/api/headlines-types.ts";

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

type MadeUpNumbers = Omit<HeadlinesResponse["factories"][number], "id">;

const HOUR = 3_600_000;
const DAYS = 30;

/** The numbers of a factory that ships more from week to week, for less and in less time. */
export const madeUpNumbers = (
  shipped: number,
  other: Partial<MadeUpNumbers> = {},
): MadeUpNumbers => ({
  shipped,
  mergedCost: {
    each: 3.67 + shipped / 20,
    cost: { ...madeUpCost(3.67 * shipped, { notReported: 2 }) },
  },
  medianMs: 1.24 * HOUR,
  completed: shipped + 4,
  days: Array.from({ length: DAYS }, (_, day) => {
    const wave = Math.sin(day * 1.7);
    return {
      shipped: Math.max(0, Math.round((shipped * (day + 4 + 3 * wave)) / 90)),
      mergedCost: 5.2 - day * 0.05 + wave * 0.2,
      medianMs: (1.9 - day * 0.022 + wave * 0.09) * HOUR,
    };
  }),
  ...other,
});

/** One in which nothing completed, so nothing was merged. */
export const nothingMerged = (): MadeUpNumbers =>
  madeUpNumbers(0, {
    mergedCost: { each: null, cost: madeUpCost(null) },
    medianMs: null,
    completed: 0,
    days: Array.from({ length: DAYS }, () => ({
      shipped: 0,
      mergedCost: null,
      medianMs: null,
    })),
  });

/** `/api/headlines` for the factories of an overview; with `of`, each has those numbers. */
export function madeUpHeadlines(
  { now, factories, problems }: OverviewResponse,
  of: (at: number) => MadeUpNumbers = (at) => madeUpNumbers(9 - at),
): HeadlinesResponse {
  const each = factories.map(({ id }, at) => ({ id, ...of(at) }));
  const merged = each.reduce((sum, { shipped }) => sum + shipped, 0);
  const [first] = each;
  return {
    now,
    range: {
      kind: "30d",
      label: "Last 30 days",
      from: minutesAgo(DAYS * 24 * 60),
      to: now,
    },
    total:
      first === undefined
        ? null
        : merged === 0
          ? nothingMerged()
          : madeUpNumbers(merged),
    factories: each,
    notRead: problems.length,
    definitions: {
      mergedCost: "What the turns of the merged tasks cost, for each of them.",
      merged: "How many tasks were merged.",
      ttcMedian: "Half of the completed tasks took less than this.",
      headlineLine:
        "A point for each day, over the seven days that end with it.",
    },
  };
}
