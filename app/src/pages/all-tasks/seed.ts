/** Made-up answers of the server for the tasks of every factory, one for each state. */
import type {
  FactoryRefView,
  OverviewResponse,
  TaskRowView,
  TasksResponse,
} from "../../../../src/ui/server/api-types.ts";
import {
  madeUpCard,
  madeUpGate,
  madeUpId,
  madeUpOverview,
  minutesAgo,
} from "../../data/made-up.ts";
import { LONG } from "../../kit/samples.ts";
import { tasksPath } from "../tasks/reads.ts";
import { ONE_OF_EACH } from "../tasks/seed.ts";

const NAMES = [
  "storefront",
  "docs-site",
  "release-train",
  "search-service",
  "mobile-app",
  "design-kit",
];

const refsOf = (names: readonly string[]): FactoryRefView[] =>
  names.map((name, at) => ({ id: madeUpId(name, at), name }));

const EACH: readonly TaskRowView[] = [...ONE_OF_EACH.values()].flatMap(
  ({ tasks }) => tasks,
);

interface Made {
  readonly overview: OverviewResponse;
  readonly answers: ReadonlyMap<string, TasksResponse>;
}

/** A machine with these factories, whose tasks are of each in turn, newest first. */
function machineOf(
  factories: readonly FactoryRefView[],
  rows: readonly TaskRowView[],
  problems: OverviewResponse["problems"] = [],
): Made {
  const [first] = factories;
  const tasks = rows
    .map((row, at) => ({
      ...row,
      factory: factories[at % factories.length] ?? first ?? row.factory,
    }))
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));
  const waiting = tasks.filter(({ status }) => status === "waiting_gate");
  const answer: TasksResponse = {
    now: minutesAgo(0),
    tasks,
    factories: [...factories],
    stages: [...new Set(tasks.flatMap(({ stage }) => stage ?? []))].toSorted(),
    runtimeAlive: true,
    definitions: {
      rework: "Visits of each stage above one, summed over the task's stages.",
    },
  };
  return {
    overview: madeUpOverview({
      gates: waiting.map(({ factory, id, name = id }) =>
        madeUpGate(factory, id.replace(/^t-/, ""), { name }),
      ),
      factories: factories.map(({ id, name }, at) => ({
        ...madeUpCard(name, at),
        id,
        openGates: waiting.filter(({ factory }) => factory.id === id).length,
      })),
      problems,
      registered: factories.length + problems.length,
    }),
    answers: new Map([[tasksPath(), answer]]),
  };
}

/** Three gates wait, each in a factory of its own. */
const SEVERAL_WAIT: readonly TaskRowView[] = [
  ...EACH,
  ...EACH.filter(({ status }) => status === "waiting_gate").flatMap((gate) => [
    { ...gate, id: "t-gate2", name: "search-synonyms" },
    { ...gate, id: "t-gate3", name: "offline-cart" },
  ]),
];

const NONE_WAITS = EACH.filter(({ status }) => status !== "waiting_gate");

export const MANY_FACTORIES = machineOf(refsOf(NAMES), SEVERAL_WAIT);
export const ONE_FACTORY = machineOf(refsOf(NAMES.slice(0, 1)), EACH);
export const NOTHING_WAITING = machineOf(refsOf(NAMES.slice(0, 3)), NONE_WAITS);
export const NO_TASK = machineOf(refsOf(NAMES.slice(0, 3)), []);

/** The state of the last factory cannot be read: the server lists the tasks of the others. */
export const ONE_UNREADABLE = machineOf(refsOf(NAMES.slice(0, 2)), EACH, [
  {
    id: madeUpId("billing", 6),
    name: "billing",
    kind: "schema",
    message:
      "its state was written by a newer version of the runtime; update this one to show it",
  },
]);

/** Two checkouts of one factory have one name. */
export const LONG_NAMES = machineOf(
  refsOf(["storefront", LONG, "storefront"]),
  EACH.map((one) => ({ ...one, name: LONG })),
);

/** The factory one of the links chooses. */
export const CHOSEN = madeUpId("docs-site", 1);
