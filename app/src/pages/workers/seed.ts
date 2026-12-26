/**
 * Made-up answers of the map, the numbers, the tasks and a worker's file, for each state of the
 * Workers page: what the workbench and the tests draw. Every name in them is made up.
 */
import type {
  FactoryMapResponse,
  MapStageView,
  MapWorkerView,
  TaskRowView,
  TaskStatus,
} from "../../../../src/ui/server/api-types.ts";
import type { FactoryFileResponse } from "../../../../src/ui/server/api/files-types.ts";
import {
  madeUpCard,
  madeUpCost,
  madeUpId,
  madeUpOverview,
  minutesAgo,
} from "../../data/made-up.ts";
import type { PageState } from "../bench.ts";

/** The first factory of the made-up server, which the page is opened in. */
const NAME = "storefront";
export const FACTORY = { id: madeUpId(NAME, 0), name: NAME };

const LONG =
  "storefront-checkout-and-payments-for-every-region-and-every-currency-with-a-name-that-does-not-fit";

const overview = madeUpOverview({
  factories: [madeUpCard(NAME, 0), madeUpCard("docs-site", 1)],
  registered: 2,
});

function stage(
  name: string,
  by: string,
  description: string,
  other: Partial<MapStageView> = {},
): MapStageView {
  return {
    name,
    description,
    scope: "root",
    kind: "leaf",
    worker: by,
    adapter: "claude-code",
    model: "made-up-large",
    session: "child",
    conversation: "worker",
    maxVisits: 3,
    maxAttempts: 2,
    gates: [],
    checks: [],
    to: [],
    prompt: "",
    ...other,
  };
}

const STAGES: MapStageView[] = [
  stage("triage", "triage", "Decide what the request needs"),
  stage("spec", "planner", "Write what will be built, and how it is proven"),
  stage("implement", "implementer", "Make the change in a worktree"),
  stage("fix", "implementer", "Answer what a review sent back"),
  stage("tests", "implementer", "Write the tests the spec names"),
  stage("review", "reviewer", "Read the change against the criteria", {
    review: { maxDiffBytes: 200_000 },
    conversation: "fresh",
  }),
  stage("security", "reviewer", "Look for what the change exposes", {
    conversation: "fresh",
  }),
];

function worker(
  id: string,
  runs: string[],
  other: Partial<MapWorkerView> = {},
): MapWorkerView {
  return {
    id,
    icon: { name: "worker", from: "none" },
    local: true,
    role: "custom",
    adapter: "claude-code",
    model: "made-up-large",
    runs,
    ...other,
  };
}

const WORKERS: MapWorkerView[] = [
  worker("foreman", ["scope root"], {
    role: "foreman",
    icon: { name: "foreman", from: "role" },
    description: "Chooses the stage that comes next",
    model: "claude-opus-5-6",
  }),
  worker("triage", ["triage"], {
    icon: { name: "triage", from: "role" },
    description: "Reads a request and says what it needs",
    sharedBase: "example/core/triage@1.0.0",
    adapter: "antigravity",
    model: "gemini-helium",
  }),
  worker("planner", ["spec"], {
    icon: { name: "analyst", from: "file" },
    description: "Writes the spec of a change",
    reasoningLevel: "high",
    // As long as a model's name with its version and date is.
    model: "claude-opus-4-5-20251001",
  }),
  worker("implementer", ["implement", "fix", "tests"], {
    description: "Makes the change and proves it",
    icon: { name: "implementer", from: "role" },
    declaredRole: "implementer",
    roleMapped: true,
  }),
  worker("reviewer", ["review", "security"], {
    description: "Reads a change it did not write",
    icon: { name: "reviewer", from: "role" },
    declaredRole: "reviewer",
    roleMapped: false,
    adapter: "codex",
    model: "other-large",
  }),
  worker("example/core/docs-writer", [], {
    local: false,
    description: "Keeps the documents with the code",
    adapter: "opencode",
    model: "anthropic/claude-sonnet-5-6",
    sharedBase: "example/core/docs-writer@2.1.0",
  }),
  worker("release-notes", [], {
    description: "Writes what changed for the people who use it",
    adapter: "made-up-harness",
  }),
];

function map(other: Partial<FactoryMapResponse> = {}): FactoryMapResponse {
  return {
    now: minutesAgo(0),
    factory: { ...FACTORY, repositories: [`example-org/${NAME}`] },
    factories: [FACTORY],
    blueprint: {
      scopes: [
        {
          name: "root",
          worker: "foreman",
          start: [{ to: "triage" }],
          stages: STAGES.map(({ name }) => name),
          depth: 0,
        },
      ],
      stages: STAGES,
    },
    workers: WORKERS,
    components: [],
    permissions: {
      default: "allow",
      rules: [
        { action: "allow", from: "runtime", kinds: ["read", "search"] },
        {
          action: "allow",
          from: "runtime",
          kinds: ["edit"],
          location: "inside",
        },
        {
          action: "deny",
          from: "runtime",
          kinds: ["edit", "delete"],
          location: "outside",
        },
        {
          action: "deny",
          from: "factory",
          kinds: ["execute"],
          commands: ["git push"],
          reason: "The runtime pushes, not an agent.",
        },
        { action: "deny", from: "runtime", under: ["$OFS_HOME"] },
      ],
      machineReplaced: false,
      factoryReplaced: false,
    },
    diagnostics: [],
    readiness: {
      canRun: true,
      unmappedRoles: [],
      missingAdapters: [],
      missingCheckouts: [],
      other: [],
    },
    ...other,
  };
}

/** A worker's own turns, as far as the page reads them; what is not said is that none was. */
const turnsOf = (
  id: string,
  tasks: number,
  turns: number,
  cost: {
    readonly each?: number;
    readonly estimatedEach?: number;
    readonly estimated?: number;
    readonly notReported?: number;
  },
) => ({
  worker: id,
  tasks: Array.from({ length: tasks }, (_, at) => `t-${id}-${at}`),
  turns,
  cost: {
    estimated: cost.estimated ?? 0,
    notReported: cost.notReported ?? 0,
  },
  each: cost.each ?? null,
  estimatedEach: cost.estimatedEach ?? null,
});

const NUMBERS = {
  workerTurns: [
    turnsOf("foreman", 165, 902, { each: 0.04 }),
    turnsOf("implementer", 165, 311, { each: 6.1 }),
    // Some of its turns reported no cost: the figure is a lower bound.
    turnsOf("reviewer", 154, 240, { each: 0.42, notReported: 7 }),
    // Its harness reports no cost and the model has a price: there is an estimate only.
    turnsOf("planner", 41, 41, { estimatedEach: 0.37, estimated: 41 }),
    // It took turns, and none reported a cost.
    turnsOf("triage", 12, 13, { notReported: 13 }),
  ],
};

function task(
  at: number,
  title: string,
  status: TaskStatus,
  stageName: string,
  usd: number | null,
): TaskRowView {
  return {
    factory: FACTORY,
    id: `t-${(at + 1).toString(36).padStart(6, "k")}`,
    title,
    status,
    stage: stageName,
    createdAt: minutesAgo(at * 95 + 30),
    statusSince: minutesAgo(at * 95 + 4),
    cost: madeUpCost(usd),
    rework: 0,
  };
}

const TASKS: TaskRowView[] = [
  task(0, "Add a gift message to the order", "waiting_gate", "implement", 1.84),
  task(1, "Round prices the same way everywhere", "running", "fix", 0.92),
  task(2, "Show the delivery date in the cart", "completed", "review", 2.1),
  task(3, "Do not charge twice on a slow network", "failed", "tests", 3.47),
  task(4, "Sort the wishlist by date", "queued", "triage", null),
  task(5, "Let a customer change the address", "completed", "security", 1.2),
  task(6, "Remove the old coupon form", "cancelled", "implement", 0.18),
  task(7, "Translate the receipt", "completed", "implement", 0.77),
  task(8, "Keep the cart after signing in", "waiting_retry", "implement", 0.5),
];

const tasksOf = (tasks: TaskRowView[]) => ({
  now: minutesAgo(0),
  tasks,
  factories: [FACTORY],
  stages: STAGES.map(({ name }) => name),
  runtimeAlive: true,
  definitions: { rework: "" },
});

const FILE_TEXT = `---
description: Makes the change and proves it
x-role: implementer
x-ofs:
  harness: claude-code # the adapter of this machine
  model: "made-up-large"
---

# Implementer

You make the change the spec describes, in the worktree you are given.

- Run the tests of what you changed before you finish.
- Say what you did not verify.

## When a review sends the change back

Answer every finding in one turn. <b>This is text, not markup.</b>
`;

function file(name: string, text: string): FactoryFileResponse {
  return {
    now: minutesAgo(0),
    name,
    kind: "worker",
    bytes: text.length,
    lines: text.replace(/\n$/, "").split("\n").length,
    text,
  };
}

const base = `/api/factory/${encodeURIComponent(FACTORY.id)}`;
const filePath = (id: string) =>
  `${base}/file?name=${encodeURIComponent(`workers/${id}/worker.md`)}`;
const numbersPath = `/api/numbers?factory=${encodeURIComponent(FACTORY.id)}&range=30d&split=worker`;
const tasksPath = `/api/tasks?factory=${encodeURIComponent(FACTORY.id)}`;

function state(
  name: string,
  answer: FactoryMapResponse,
  other: Partial<PageState> & { readonly tasks?: TaskRowView[] } = {},
): PageState {
  const { tasks = TASKS, ...rest } = other;
  return {
    name,
    overview,
    answers: new Map<string, object>([
      [base, answer],
      [numbersPath, NUMBERS],
      [tasksPath, tasksOf(tasks)],
      ...answer.workers
        .filter((one) => one.local && one.id !== "release-notes")
        .map((one): [string, object] => [
          filePath(one.id),
          file(`workers/${one.id}/worker.md`, FILE_TEXT),
        ]),
    ]),
    ...rest,
  };
}

const long = map({
  workers: [
    worker(
      LONG,
      STAGES.map(({ name }) => name),
      {
        description: `${LONG} ${LONG}`,
        model: LONG,
        adapter: LONG,
        sharedBase: `${LONG}@1.0.0`,
      },
    ),
    ...WORKERS,
  ],
  blueprint: {
    scopes: [],
    stages: STAGES.map((one) => ({
      ...one,
      worker: LONG,
      description: `${one.description} ${LONG}`,
    })),
  },
});

export const WORKERS_STATES = {
  list: state("The workers of a factory", map()),
  empty: state("A factory without a worker", map({ workers: [] })),
  "files-wrong": state(
    "A factory whose files do not load",
    map({
      workers: [],
      diagnostics: [
        {
          code: "yaml-parse",
          severity: "error",
          message: "factory.yaml: a mapping was expected",
          file: "factory.yaml",
        },
      ],
    }),
  ),
  "long-names": state("Long names", long),
  loading: { name: "The server has not answered yet", server: "not yet" },
  unavailable: { name: "The server does not answer", server: "no" },
  worker: state("One worker", map(), { at: "workers/implementer" }),
  "worker-definition": state("One worker, its file", map(), {
    at: "workers/implementer?tab=definition",
  }),
  "worker-tasks": state("One worker, its tasks", map(), {
    at: "workers/implementer?tab=tasks",
  }),
  "worker-warned": state(
    "A worker whose file has a warning",
    map({
      diagnostics: [
        {
          code: "role-unmapped",
          severity: "warning",
          message: "the role reviewer is not mapped on this machine",
          file: "workers/reviewer/worker.md",
        },
      ],
    }),
    { at: "workers/reviewer" },
  ),
  "worker-no-cost": state(
    "A worker none of whose turns reported a cost",
    map(),
    { at: "workers/triage" },
  ),
  "worker-shared": state("A shared worker, which has no file here", map(), {
    at: "workers/example/core/docs-writer",
  }),
  "worker-idle": state("A worker on no stage, whose file is not shown", map(), {
    at: "workers/release-notes",
    tasks: [],
  }),
  "worker-long": state("One worker, long names", long, {
    at: `workers/${LONG}`,
  }),
  "worker-missing": state("A worker the factory does not have", map(), {
    at: "workers/nobody",
  }),
  "worker-loading": {
    name: "One worker, the server has not answered yet",
    at: "workers/implementer",
    server: "not yet",
  },
} satisfies Record<string, PageState>;
