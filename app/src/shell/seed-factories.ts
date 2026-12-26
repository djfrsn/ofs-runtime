/** The made-up factories of the frame's states (`seed.ts`), and the tasks that run and wait in them. */
import type {
  FactoryCardView,
  FactoryRefView,
  OverviewResponse,
  TaskRowView,
  TasksResponse,
} from "../../../src/ui/server/api-types.ts";
import { minutesAgo } from "../data/made-up.ts";
import { tasksPath } from "../pages/tasks/reads.ts";
import { task } from "../pages/tasks/seed.ts";

/** A factory of a state: its name, with what differs from one that is ready. */
export interface SeedFactory {
  readonly name: string;
  /** Null for a folder outside git. */
  readonly branch?: string | null;
  readonly errors?: number;
  readonly canRun?: boolean;
  /** Its state cannot be read: it is among the overview's problems. */
  readonly hidden?: boolean;
  /** How many of its tasks run; without it the server is one that does not say which do. */
  readonly running?: number;
  /** How many of its tasks wait at a gate, where that is not what the state says of the first. */
  readonly waiting?: number;
}

/** Factories that are ready, by name. */
export const ready = (...names: readonly string[]): SeedFactory[] =>
  names.map((name) => ({ name }));

export const LONG_NAME =
  "storefront-checkout-and-payments-for-every-region-and-every-currency-with-a-name-that-does-not-fit";

/** A factory in each state the sidebar tells apart. */
export const PROBLEMS: readonly SeedFactory[] = [
  { name: "storefront" },
  { name: "docs-site", canRun: false },
  { name: "release-train", errors: 2, canRun: false },
  { name: "billing", errors: 1, canRun: false },
  { name: "support-desk", hidden: true },
  { name: "scratch", branch: null },
];

/** The states of the counts of running and waiting tasks. */
export const WORK_STATES: readonly (readonly [
  id: string,
  state: { readonly name: string; readonly factories: readonly SeedFactory[] },
])[] = [
  [
    "work",
    {
      name: "Tasks that run and that wait",
      factories: [
        { name: "storefront", running: 3, waiting: 1 },
        { name: "docs-site", running: 12, waiting: 4 },
        { name: "release-train", running: 3, waiting: 0 },
        { name: "billing", running: 0, waiting: 0 },
        { name: "support-desk", canRun: false, running: 1, waiting: 1 },
      ],
    },
  ],
  [
    "work-runs",
    {
      name: "Tasks that run, and none that waits",
      factories: [{ name: "storefront", running: 3, waiting: 0 }],
    },
  ],
  [
    "work-waits",
    {
      name: "A task that waits, and none that runs",
      factories: [{ name: "storefront", running: 0, waiting: 1 }],
    },
  ],
  [
    "work-much",
    {
      name: "More than 99 tasks that run and that wait",
      factories: [
        { name: "storefront", running: 104, waiting: 120 },
        { name: LONG_NAME, running: 104, waiting: 120 },
      ],
    },
  ],
];

/** The ids of that many tasks that run. */
export const runningIds = (count: number): string[] =>
  Array.from({ length: count }, (_, at) => `t-run${at + 1}`);

/** One more that waits to run a command again, beside those that run. */
const AGAIN = "t-again1";

/** Which tasks of a card run, as the server says it; where any runs, one more waits. */
export const listedOf = (
  ids: readonly string[],
): NonNullable<FactoryCardView["listed"]> => ({
  waiting: [],
  answered: [],
  running: [...ids],
  paused: [],
  retrying: ids.length === 0 ? [] : [AGAIN],
  limits: [],
  queued: 0,
  blocked: 0,
  held: 0,
  failed: 0,
});

const TITLES = [
  "Keep more than one address for a buyer",
  `Export orders as a spreadsheet for ${LONG_NAME}`,
  "Round prices the same way everywhere",
];
const STAGES = ["implement", "review", "wait-for-ci"];

/** The row of a running task: the number in its id says which it is, and how old. */
function runningRow(factory: FactoryRefView, id: string): TaskRowView {
  if (id === AGAIN)
    return {
      ...task("", 20, { factory }),
      id,
      name: "Sort the notes by date",
      stage: "wait-for-ci",
      status: "waiting_retry",
    };
  const number = Number(id.replace("t-run", ""));
  const at = (number - 1) % TITLES.length;
  return {
    ...task("", number * 14, { factory }),
    id,
    name: TITLES[at] ?? "",
    stage: STAGES[at] ?? "",
    status: "running",
  };
}

/** `/api/tasks` of one factory of an overview that says which tasks run; undefined for any other. */
export function tasksIn(
  { now, factories, gates }: OverviewResponse,
  path: string,
): TasksResponse | undefined {
  const card = factories.find((one) => tasksPath(one.id) === path);
  if (card?.listed === undefined) return undefined;
  const factory = { id: card.id, name: card.name };
  const { running, retrying } = card.listed;
  const rows = [
    ...[...running, ...retrying].map((one) => runningRow(factory, one)),
    ...gates
      .filter((gate) => gate.factory.id === card.id)
      .map(
        (gate): TaskRowView => ({
          ...task("", 5, { factory, status: "waiting_gate" }),
          id: gate.taskId,
          title: gate.taskTitle,
          stage: gate.stage,
          statusSince: minutesAgo(2),
        }),
      ),
  ];
  return {
    now,
    tasks: rows.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt)),
    factories: [factory],
    stages: STAGES,
    runtimeAlive: true,
    definitions: { rework: "How often a task was sent back." },
  };
}
