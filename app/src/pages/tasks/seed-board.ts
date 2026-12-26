/** Made-up answers for the board: tasks at the stages of a blueprint that has a scope in it. */
import type {
  FactoryMapResponse,
  MapBlueprintView,
  TaskRowView,
} from "../../../../src/ui/server/api-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import { UNBROKEN } from "../../kit/samples.ts";
import {
  madeUpBlueprint,
  madeUpStage,
} from "../blueprint/layout/blueprints.ts";
import { tasksPath } from "./reads.ts";
import {
  answerOf,
  EACH,
  FACTORY,
  IN_STATES,
  manyTasks,
  task,
  WITH_BLOCKED,
} from "./seed.ts";

const inWork = { scope: "work" } as const;

const BLUEPRINT = madeUpBlueprint({ root: ["scoping"], work: ["implement"] }, [
  madeUpStage("scoping", ["spec"]),
  madeUpStage("spec", ["work"]),
  madeUpStage("work", ["security-check"], { kind: "scope", prompt: "" }),
  madeUpStage("implement", ["review"], inWork),
  madeUpStage("review", ["end"], inWork),
  madeUpStage("security-check", ["wait-for-ci"]),
  madeUpStage("wait-for-ci", ["wait-for-review"]),
  madeUpStage("wait-for-review", ["deliver"]),
  madeUpStage("deliver", ["end"]),
]);

const mapOf = (blueprint: MapBlueprintView): FactoryMapResponse => ({
  blueprint,
  now: minutesAgo(0),
  factory: { ...FACTORY, repositories: ["example-org/storefront"] },
  factories: [FACTORY],
  workers: [],
  components: [],
  permissions: {
    default: "deny",
    rules: [],
    machineReplaced: false,
    factoryReplaced: false,
  },
  readiness: {
    canRun: true,
    unmappedRoles: [],
    missingAdapters: [],
    missingCheckouts: [],
    other: [],
  },
  diagnostics: [],
});

/** What the made-up server answers to the two questions of the board. */
const answers = (tasks: TaskRowView[], blueprint = BLUEPRINT) =>
  new Map<string, object>([
    [tasksPath(FACTORY.id), answerOf(tasks)],
    [`/api/factory/${encodeURIComponent(FACTORY.id)}`, mapOf(blueprint)],
  ]);

const ended = (one: TaskRowView) => one.finishedAt !== undefined;

export const STANDING = answers(EACH);

/** Tasks of a factory with states, those under way at one stage. */
export const STANDING_IN_STATES = answers(
  IN_STATES.map((one) => ({ ...one, stage: "implement" })),
);

/** One of them needs a decision. */
export const STANDING_BLOCKED = answers(WITH_BLOCKED);

/** More tasks have finished than the board has cards for. */
export const MANY_FINISHED = answers([
  ...EACH,
  ...manyTasks(60).filter(({ status }) => status === "completed"),
]);

/** Every task has finished. */
export const NONE_STANDING = answers(EACH.filter(ended));

/** One was at a stage that was taken out of the blueprint since. */
export const LOST = answers([
  ...EACH,
  task("lost", 90, {
    name: "size-chart",
    title: "Show the size chart beside a product",
    stage: "translate",
  }),
]);

/** One long column. */
export const CROWDED = answers([
  ...EACH,
  ...manyTasks(240).map(
    (one): TaskRowView => ({ ...one, status: "running", stage: "implement" }),
  ),
]);

export const LONG_BOARD = answers(
  EACH.map((one) => ({
    ...one,
    name: one.id === "t-held" ? UNBROKEN : `${one.title}. `.repeat(6).trim(),
    ...(one.stage === "implement" && { stage: UNBROKEN }),
    startedBy: { kind: "trigger", automation: UNBROKEN, key: "412" },
    rework: one.rework * 1000,
  })),
  madeUpBlueprint({ root: ["scoping"] }, [
    madeUpStage("scoping", ["spec"]),
    madeUpStage("spec", [UNBROKEN]),
    madeUpStage(UNBROKEN, [`${UNBROKEN}empty`]),
    madeUpStage(`${UNBROKEN}empty`, ["end"]),
  ]),
);
